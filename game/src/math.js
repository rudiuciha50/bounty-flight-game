// Small maths kit: vectors in plain objects, clamped interpolation, a
// deterministic hash noise and the perspective helpers every other module uses.
// Nothing here knows about aircraft or scenery: it is only arithmetic.

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => t * t * (3 - 2 * t);
export const mix = lerp;

/** Wraps an angle in radians to (-PI, PI]. */
export function wrapPi(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

/** Wraps a heading in degrees to [0, 360). */
export function wrap360(d) {
  const v = d % 360;
  return v < 0 ? v + 360 : v;
}

/** Moves `a` toward `b` by at most `step`. */
export function approach(a, b, step) {
  return a < b ? Math.min(a + step, b) : Math.max(a - step, b);
}

export const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a, s) => v3(a.x * s, a.y * s, a.z * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const len = (a) => Math.hypot(a.x, a.y, a.z);
export const cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);

export function norm(a) {
  const l = len(a) || 1;
  return v3(a.x / l, a.y / l, a.z / l);
}

/** Unit vector for a heading (degrees, 0 = north, 90 = east) and pitch (radians). */
export function headingVector(headingDeg, pitch = 0) {
  const h = headingDeg * DEG;
  const c = Math.cos(pitch);
  return v3(Math.sin(h) * c, Math.sin(pitch), Math.cos(h) * c);
}

/* --- deterministic noise ------------------------------------------------- */

function hash2(ix, iy) {
  let h = ix * 374761393 + iy * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return (h >>> 0) / 4294967295;
}

/** Value noise in [0,1], smooth, cheap enough for a 60 Hz terrain probe. */
export function noise2(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

/** Fractal sum of `octaves` noise layers, returned in [0,1]. */
export function fbm(x, y, octaves = 5, gain = 0.5, lacunarity = 2.03) {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i += 1) {
    sum += noise2(fx, fy) * amp;
    norm += amp;
    amp *= gain;
    fx *= lacunarity;
    fy *= lacunarity;
  }
  return sum / norm;
}

/** Ridged noise: sharp crests for mountain spines. */
export function ridge(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i += 1) {
    const n = 1 - Math.abs(noise2(fx, fy) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.07;
    fy *= 2.07;
  }
  return sum / norm;
}

/** Seeded pseudo random numbers, so every frame of a shot is repeatable. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* --- camera and projection ----------------------------------------------- */

/**
 * A pinhole camera. `basis` is rebuilt from yaw/pitch/roll so a chase camera can
 * bank with the aircraft without ever letting the horizon wobble on its own.
 */
export class Camera {
  constructor(width, height, fovDeg = 68) {
    this.width = width;
    this.height = height;
    this.fov = fovDeg * DEG;
    this.pos = v3(0, 500, 0);
    this.forward = v3(0, 0, 1);
    this.right = v3(1, 0, 0);
    this.up = v3(0, 1, 0);
    this.focal = 0;
    this.near = 1.2;
    this.pitchLadderRoll = 0;
    this.resize(width, height, fovDeg);
  }

  resize(width, height, fovDeg = this.fov * RAD) {
    this.width = width;
    this.height = height;
    this.fov = fovDeg * DEG;
    this.focal = height / 2 / Math.tan(this.fov / 2);
  }

  /** Places the camera and its basis from a position, a look direction and a roll (radians). */
  aim(pos, forward, roll = 0) {
    this.pos = pos;
    const f = norm(forward);
    const worldUp = v3(0, 1, 0);
    // Right-handed basis: right = up x forward, up = forward x right, both unit.
    let right = cross(worldUp, f);
    if (len(right) < 1e-5) right = v3(1, 0, 0);
    right = norm(right);
    let up = norm(cross(f, right));
    if (roll) {
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      const r2 = add(scale(right, c), scale(up, s));
      const u2 = add(scale(up, c), scale(right, -s));
      right = r2;
      up = u2;
    }
    this.forward = f;
    this.right = right;
    this.up = up;
  }

  /** World point to camera space (x right, y up, z forward). */
  toCamera(p) {
    const rx = p.x - this.pos.x;
    const ry = p.y - this.pos.y;
    const rz = p.z - this.pos.z;
    return {
      x: rx * this.right.x + ry * this.right.y + rz * this.right.z,
      y: rx * this.up.x + ry * this.up.y + rz * this.up.z,
      z: rx * this.forward.x + ry * this.forward.y + rz * this.forward.z,
    };
  }

  /** Camera space to pixels. `out` is reused to keep the draw loop allocation free. */
  project(c, out) {
    const z = c.z < 0.05 ? 0.05 : c.z;
    const s = this.focal / z;
    out.x = this.width / 2 + c.x * s;
    out.y = this.height / 2 - c.y * s;
    out.z = c.z;
    return out;
  }

  /** Pixels per metre at `distance`, for sizing billboards honestly. */
  scaleAt(distance) {
    return this.focal / Math.max(1, distance);
  }
}
