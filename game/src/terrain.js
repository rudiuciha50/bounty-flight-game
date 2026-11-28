// The island: a height field, a sampled colour-and-light table over it, the
// airfield, the target rings and the ground scenery.
//
// Terrain is drawn as a height field rather than as polygons: every screen column
// marches a ray outward and paints the ground it crosses, which is exact, fast,
// and leaves a depth buffer that ground props are tested against.
import { DEG, clamp, fbm, ridge, smoothstep, lerp, v3 } from './math.js';

export const TERRAIN = {
  extent: 9500, // metres from the middle to the sampled table's edge
  tableSize: 224, // samples per side of the height table
  runway: { length: 2600, width: 64 },
};

/** The bay's shoreline, a gentle curve so the coast reads from any angle. */
function coastX(z) {
  return -2700 + 700 * Math.sin(z * 0.00038) + 300 * Math.sin(z * 0.00095 + 2.1);
}

/** Height in metres at world (x, z); the sea is below zero. */
export function heightAt(x, z) {
  const seaT = smoothstep(clamp((x - coastX(z)) / 1100, 0, 1));
  // A low, rolling plain with the odd swell, so the field sits in open country.
  let land = 12 + 52 * fbm(x * 0.00042 + 4.1, z * 0.00042 - 2.7, 4);
  // The mountain belt: a spine north-east of the island, its feet inside sight of
  // the airfield and its summits a destination on the course.
  const d = Math.hypot((x - 900) * 0.85, (z - 3900) * 0.6);
  const mountainMask = Math.pow(smoothstep(clamp((d - 900) / 5200, 0, 1)), 1.7);
  // Only the crests of the ridge noise become peaks, so the belt has clear edges.
  const peaks = smoothstep(clamp((ridge(x * 0.0004 + 3.2, z * 0.0004 - 1.7, 5) - 0.34) / 0.5, 0, 1));
  land += peaks * 1900 * mountainMask;
  land += ridge(x * 0.0013 - 8.4, z * 0.0013 + 5.1, 4) * 150 * mountainMask;
  // A wooded ridge south of the field, lower and softer than the peaks.
  const ridgeMask = smoothstep(clamp((Math.hypot(x * 0.9, z + 4300) - 700) / 2600, 0, 1));
  land += ridge(x * 0.00085 - 11.4, z * 0.00085 + 3.1, 4) * 460 * ridgeMask;
  land += fbm(x * 0.0026, z * 0.0026, 3) * 9;
  let h = lerp(-18, land, seaT);
  // The airfield sits on a plateau levelled to the runway.
  const r = Math.hypot(x * 0.9, z * 0.62);
  h = lerp(h, 0, 1 - smoothstep(clamp((r - 1150) / 1500, 0, 1)));
  return h;
}

function mixColor(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Ground colour at a sample: water reflects the sky, the airfield plain is mown
 * meadow with field patches, sand only where land meets the bay, forest darkens
 * the lower slopes, then rock and snow take over with height.
 */
function groundColor(x, z, h, slope) {
  if (h < -1) {
    const deep = clamp(-h / 130, 0, 1);
    return mixColor([104, 164, 178], [34, 92, 118], deep);
  }
  const shore = x - coastX(z);
  if (h < 9 && shore < 300) return mixColor([190, 174, 130], [210, 196, 158], clamp(h / 9, 0, 1));
  const alt = clamp(h / 1500, 0, 1);
  const fields = fbm(x * 0.0011 + 7.7, z * 0.0011 - 3.1, 3);
  let c = mixColor([110, 136, 72], [96, 120, 64], clamp(h / 520, 0, 1));
  if (fields > 0.56) c = mixColor(c, [140, 152, 84], clamp((fields - 0.56) * 3.4, 0, 0.75));
  if (fields < 0.4) c = mixColor(c, [84, 112, 60], clamp((0.4 - fields) * 3.4, 0, 0.7));
  const forest = fbm(x * 0.0009 + 21, z * 0.0009 - 13, 3);
  if (forest > 0.5 && h > 40 && h < 820) c = mixColor(c, [42, 66, 48], clamp((forest - 0.5) * 6, 0, 0.92));
  if (slope > 0.5 || h > 780) c = mixColor(c, [112, 104, 96], clamp((h - 780) / 320 + (slope - 0.5) * 0.9, 0, 0.95));
  if (alt > 0.55) c = mixColor(c, [132, 130, 124], clamp((alt - 0.55) * 2.2, 0, 1));
  if (h > 1080) c = mixColor(c, [238, 242, 246], clamp((h - 1080) / 160, 0, 1));
  return c;
}

const HAZE = [188, 204, 214];
const SEA_TINT = [96, 150, 170];
/** Sun direction: south-west and low, the same light the sky's sun is drawn from. */
export const SUN_DIR = (() => {
  const az = 246 * (Math.PI / 180);
  const el = 16 * (Math.PI / 180);
  const x = Math.sin(az) * Math.cos(el);
  const y = Math.sin(el);
  const z = Math.cos(az) * Math.cos(el);
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
})();

/**
 * Builds the height, colour and light table once. Sampling is bilinear at run
 * time, so a 224 by 224 table covers nine and a half kilometres each way with
 * about 85 metre cells, plenty for a landscape seen from the air.
 */
export function buildTerrain() {
  const n = TERRAIN.tableSize;
  const E = TERRAIN.extent;
  const step = (E * 2) / (n - 1);
  const height = new Float32Array(n * n);
  const rgb = new Uint8Array(n * n * 3);
  const light = new Uint8Array(n * n);
  for (let j = 0; j < n; j += 1) {
    const z = -E + j * step;
    for (let i = 0; i < n; i += 1) {
      const x = -E + i * step;
      height[j * n + i] = heightAt(x, z);
    }
  }
  for (let j = 0; j < n; j += 1) {
    const z = -E + j * step;
    for (let i = 0; i < n; i += 1) {
      const x = -E + i * step;
      const k = j * n + i;
      const h = height[k];
      const hx = height[j * n + Math.min(n - 1, i + 1)] - height[j * n + Math.max(0, i - 1)];
      const hz = height[Math.min(n - 1, j + 1) * n + i] - height[Math.max(0, j - 1) * n + i];
      const gx = hx / (2 * step);
      const gz = hz / (2 * step);
      const slope = Math.hypot(gx, gz);
      const c = groundColor(x, z, h, slope);
      rgb[k * 3] = c[0];
      rgb[k * 3 + 1] = c[1];
      rgb[k * 3 + 2] = c[2];
      // Surface normal from the height gradient, lit by the sun and sky.
      const nl = Math.hypot(gx, 1, gz);
      const nx = -gx / nl;
      const ny = 1 / nl;
      const nz = -gz / nl;
      const lam = Math.max(0, nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z);
      light[k] = clamp(255 * (0.62 + 0.60 * lam + 0.10 * ny), 0, 255);
    }
  }
  return { n, E, step, height, rgb, light };
}

/** Bilinear height from the table. */
export function tableHeight(mesh, x, z) {
  const { n, E, step, height } = mesh;
  const fx = clamp((x + E) / step, 0, n - 1.001);
  const fz = clamp((z + E) / step, 0, n - 1.001);
  const i = fx | 0;
  const j = fz | 0;
  const tx = fx - i;
  const tz = fz - j;
  const k = j * n + i;
  return lerp(lerp(height[k], height[k + 1], tx), lerp(height[k + n], height[k + n + 1], tx), tz);
}

/* --- terrain rasterizer ------------------------------------------------------ */

const depth = { buf: null, w: 0, h: 0, cell: 4 };

function ensureDepth(w, h) {
  const cw = Math.ceil(w / depth.cell);
  const ch = Math.ceil(h / depth.cell);
  if (depth.w !== cw || depth.h !== ch) {
    depth.buf = new Float32Array(cw * ch);
    depth.w = cw;
    depth.h = ch;
  }
  depth.buf.fill(1e9);
}

/** Distance of the terrain in front of a pixel, for props' own depth test. */
export function terrainDepthAt(px, py) {
  if (!depth.buf) return 1e9;
  const cx = Math.floor(px / depth.cell);
  const cy = Math.floor(py / depth.cell);
  if (cy < 0 || cy >= depth.h || cx < 0 || cx >= depth.w) return 1e9;
  return depth.buf[cy * depth.w + cx];
}

/**
 * Draws the island. Each column of pixels walks a ray from the far edge of the
 * table back toward the camera, painting the ground it crosses and recording the
 * distance it painted, which later props test against.
 */
export function drawTerrain(ctx, cam, mesh, time) {
  const W = cam.width;
  const H = cam.height;
  ensureDepth(W, H);
  const cx = W / 2;
  const cy = H / 2;
  const focal = cam.focal;
  const { n, E, step, height, rgb, light } = mesh;
  const camX = cam.pos.x;
  const camY = cam.pos.y;
  const camZ = cam.pos.z;
  const fx = cam.forward.x, fy = cam.forward.y, fz = cam.forward.z;
  const rx = cam.right.x, ry = cam.right.y, rz = cam.right.z;
  const ux = cam.up.x, uy = cam.up.y, uz = cam.up.z;
  const dMax = 13500;
  const dMin = 45;
  const span = 2;
  let samples = 0;
  let cOut = 0, cBehind = 0, cSteps = 0, cPaint = 0;

  for (let px = 0; px < W; px += span) {
    const sx = (px + span / 2 - cx) / focal;
    let dirX = fx + rx * sx;
    let dirY = fy + ry * sx;
    let dirZ = fz + rz * sx;
    const dl = Math.hypot(dirX, dirY, dirZ) || 1;
    dirX /= dl; dirY /= dl; dirZ /= dl;
    let prevY = H + 2;
    let d = dMin;
    while (d < dMax) {
      const wx = camX + dirX * d;
      const wz = camZ + dirZ * d;
      if (wx < -E || wx > E || wz < -E || wz > E) {
        cOut += 1; d *= 1.06;
        continue;
      }
      const fxT = (wx + E) / step;
      const fzT = (wz + E) / step;
      const i = fxT | 0;
      const j = fzT | 0;
      const tx = fxT - i;
      const tz = fzT - j;
      const k = j * n + i;
      let gh = lerp(lerp(height[k], height[k + 1], tx), lerp(height[k + n], height[k + n + 1], tx), tz);
      if (gh < 0) gh = 0; // the sea is a flat plane at zero
      const vx = wx - camX;
      const vy = gh - camY;
      const vz = wz - camZ;
      const cz = vx * fx + vy * fy + vz * fz;
      if (cz <= 0.5) {
        cBehind += 1; d *= 1.06;
        continue;
      }
      const cxCam = vx * rx + vy * ry + vz * rz;
      const cyCam = vx * ux + vy * uy + vz * uz;
      const s = focal / cz;
      const py = cy - cyCam * s;
      samples += 1;
      if (py < prevY) {
        const r = rgb[k * 3], g = rgb[k * 3 + 1], b = rgb[k * 3 + 2];
        const lit = light[k] / 255;
        const fog = clamp((d - 2200) / 11000, 0, 1) * 0.85;
        const water = height[k] < 0 && height[k + 1] < 0 && height[k + n] < 0 && height[k + n + 1] < 0;
        let cr = r * lit;
        let cg = g * lit;
        let cb = b * lit;
        if (water) {
          // Water: the sky's colour, with a warm sun glint near the sun's bearing.
          const pxs = cx + cxCam * s;
          const glint = Math.max(0, 1 - Math.abs(pxs - (cx + SUN_DIR.x * 320)) / 380);
          cr = SEA_TINT[0] + 90 * glint;
          cg = SEA_TINT[1] + 80 * glint;
          cb = SEA_TINT[2] + 60 * glint;
          // A little ripple shading for texture.
          const rip = 0.94 + 0.06 * Math.sin(wx * 0.02 + wz * 0.017 + time * 0.7);
          cr *= rip; cg *= rip; cb *= rip;
        }
        cr = cr + (HAZE[0] - cr) * fog;
        cg = cg + (HAZE[1] - cg) * fog;
        cb = cb + (HAZE[2] - cb) * fog;
        ctx.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
        const y0 = Math.max(0, Math.floor(py));
        const y1 = Math.min(H, Math.ceil(prevY));
        if (y1 > y0) ctx.fillRect(px, y0, span, y1 - y0);
        // Depth buffer for props: this strip is the ground at distance d.
        const dCx0 = Math.max(0, Math.floor(px / depth.cell));
        const dCx1 = Math.min(depth.w, Math.ceil((px + span) / depth.cell));
        const dCy0 = Math.max(0, Math.floor(y0 / depth.cell));
        const dCy1 = Math.min(depth.h, Math.ceil(y1 / depth.cell));
        for (let yy = dCy0; yy < dCy1; yy += 1) {
          for (let xx = dCx0; xx < dCx1; xx += 1) {
            const idx = yy * depth.w + xx;
            if (d < depth.buf[idx]) depth.buf[idx] = d;
          }
        }
        cPaint += 1;
        prevY = py;
        if (prevY <= 0) break;
      }
      cSteps += 1;
      d += Math.max(3, d * 0.012);
    }
  }
  drawTerrain.samples = samples;
  drawTerrain.counters = { cOut, cBehind, cSteps, cPaint };
}

/* --- flat world pieces: runway, buildings, rings ----------------------------- */

const RUN = TERRAIN.runway;
const runwayZ0 = -RUN.length / 2;
const runwayZ1 = RUN.length / 2;

/** Surface height of the runway plane (the plateau is levelled to zero). */
export const RUNWAY_Y = 0.6;

const proj = { x: 0, y: 0, z: 0 };

function poly(ctx, cam, pts, fill, stroke, lw = 1) {
  const out = [];
  let anyNear = false;
  for (let i = 0; i < pts.length; i += 1) {
    const c = cam.toCamera(pts[i]);
    if (c.z < 0.6) return false;
    const p = cam.project(c, proj);
    if (p.x > -1500 && p.x < cam.width + 1500) anyNear = true;
    out.push({ x: p.x, y: p.y });
  }
  if (!anyNear) return false;
  ctx.beginPath();
  ctx.moveTo(out[0].x, out[0].y);
  for (let i = 1; i < out.length; i += 1) ctx.lineTo(out[i].x, out[i].y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
  return true;
}

function flatRect(x0, z0, x1, z1, y) {
  return [v3(x0, y, z0), v3(x1, y, z0), v3(x1, y, z1), v3(x0, y, z1)];
}

/** The runway's tarmac, centreline, threshold bars and edge lights. */
export function drawRunway(ctx, cam) {
  const half = RUN.width / 2;
  poly(ctx, cam, flatRect(-half, runwayZ0, half, runwayZ1, RUNWAY_Y), '#33363a');
  poly(ctx, cam, flatRect(-half - 30, runwayZ0, -half, runwayZ1, RUNWAY_Y - 0.2), '#3c5c38');
  poly(ctx, cam, flatRect(half, runwayZ0, half + 30, runwayZ1, RUNWAY_Y - 0.2), '#3c5c38');
  for (let z = runwayZ0 + 70; z < runwayZ1 - 40; z += 120) {
    poly(ctx, cam, flatRect(-2.4, z, 2.4, z + 64, RUNWAY_Y + 0.05), '#eceae0');
  }
  for (let s = 0; s < 2; s += 1) {
    const z0 = s === 0 ? runwayZ0 + 10 : runwayZ1 - 50;
    for (let k = 0; k < 8; k += 1) {
      const x = -half + 9 + k * ((RUN.width - 18) / 8);
      poly(ctx, cam, flatRect(x + 1.2, z0, x + 5.4, z0 + 40, RUNWAY_Y + 0.05), '#f4f2e8');
    }
  }
  for (let z = runwayZ0; z <= runwayZ1; z += 64) {
    for (let s = -1; s <= 1; s += 2) {
      const p = cam.project(cam.toCamera(v3(s * (half + 4), RUNWAY_Y + 1.4, z)), proj);
      if (p.z < 2) continue;
      const r = clamp(cam.scaleAt(p.z) * 0.9, 1, 4.5);
      ctx.fillStyle = 'rgba(255,228,158,0.95)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Shaded box, for hangars, the tower and apron blocks. */
function box(ctx, cam, x, z, sx, sz, hgt, top, side) {
  const y0 = Math.max(0, tableHeightSafe(x, z)) + 0.4;
  const y1 = y0 + hgt;
  const a = v3(x - sx, y0, z - sz);
  const b = v3(x + sx, y0, z - sz);
  const c = v3(x + sx, y0, z + sz);
  const d = v3(x - sx, y0, z + sz);
  const A = v3(a.x, y1, a.z);
  const B = v3(b.x, y1, b.z);
  const C = v3(c.x, y1, c.z);
  const D = v3(d.x, y1, d.z);
  poly(ctx, cam, [a, b, c, d], side);
  poly(ctx, cam, [A, B, C, D], top);
  poly(ctx, cam, [a, b, B, A], side);
  poly(ctx, cam, [b, c, C, B], side);
  poly(ctx, cam, [c, d, D, C], side);
  poly(ctx, cam, [d, a, A, D], side);
}

let terrainRef = null;
function tableHeightSafe(x, z) {
  return terrainRef ? tableHeight(terrainRef, x, z) : heightAt(x, z);
}

/** The airfield around the runway: apron, hangars, tower, windsock. */
export function drawAirfield(ctx, cam) {
  drawRunway(ctx, cam);
  poly(ctx, cam, flatRect(RUN.width / 2 + 26, -430, RUN.width / 2 + 320, 180, RUNWAY_Y - 0.2), '#4c5054');
  box(ctx, cam, 250, -270, 38, 54, 21, '#9aa0a5', '#5f6469');
  box(ctx, cam, 250, -120, 38, 54, 21, '#9aa0a5', '#5f6469');
  box(ctx, cam, 256, 60, 42, 36, 17, '#a4aaae', '#666b70');
  box(ctx, cam, 156, -540, 8, 8, 32, '#ccd0d4', '#8d9296');
  box(ctx, cam, 156, -540, 14, 14, 9, '#8fe0ee', '#4d727b');
  // Windsock: a pole and a bright cone by the threshold.
  box(ctx, cam, -120, -240, 1.2, 1.2, 12, '#dddddd', '#bbbbbb');
  poly(ctx, cam, [v3(-119, 12, -240), v3(-112, 11, -240), v3(-104, 10.4, -240), v3(-104, 10.4, -238), v3(-112, 11, -238), v3(-119, 12, -238)], '#e2603c');
}

export function bindTerrain(mesh) {
  terrainRef = mesh;
}

/** A target ring the pilot flies through: a lit annulus with corner ticks. */
export function drawRing(ctx, cam, ring, time) {
  const { pos, radius, heading, active, index } = ring;
  const h = heading * DEG;
  const rightX = Math.cos(h);
  const rightZ = -Math.sin(h);
  const segs = 44;
  const outer = [];
  const inner = [];
  for (let i = 0; i < segs; i += 1) {
    const a = (i / segs) * Math.PI * 2;
    const ox = Math.cos(a);
    const oy = Math.sin(a);
    const c1 = cam.toCamera(v3(pos.x + rightX * ox * radius, pos.y + oy * radius, pos.z + rightZ * ox * radius));
    if (c1.z < 1) return;
    outer.push(cam.project(c1, { x: 0, y: 0, z: 0 }));
    const c2 = cam.toCamera(v3(pos.x + rightX * ox * (radius - 3.4), pos.y + oy * (radius - 3.4), pos.z + rightZ * ox * (radius - 3.4)));
    inner.push(cam.project(c2, { x: 0, y: 0, z: 0 }));
  }
  const pulse = 0.5 + 0.5 * Math.sin(time * 3 + index);
  ctx.beginPath();
  for (let i = 0; i < segs; i += 1) {
    if (i === 0) ctx.moveTo(outer[i].x, outer[i].y);
    else ctx.lineTo(outer[i].x, outer[i].y);
  }
  for (let i = segs - 1; i >= 0; i -= 1) ctx.lineTo(inner[i].x, inner[i].y);
  ctx.closePath();
  ctx.fillStyle = active ? `rgba(255,190,70,${0.42 + 0.34 * pulse})` : 'rgba(120,150,170,0.28)';
  ctx.fill();
  ctx.strokeStyle = active ? 'rgba(255,244,214,0.95)' : 'rgba(170,190,205,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (!active) return;
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const c = cam.toCamera(v3(
      pos.x + rightX * Math.cos(a) * (radius + 6),
      pos.y + Math.sin(a) * (radius + 6),
      pos.z + rightZ * Math.cos(a) * (radius + 6),
    ));
    if (c.z < 1) continue;
    const p = cam.project(c, { x: 0, y: 0, z: 0 });
    ctx.fillStyle = 'rgba(255,220,120,0.95)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}
