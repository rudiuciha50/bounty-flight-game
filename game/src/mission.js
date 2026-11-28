// The sortie: a gate course around the island, the clock, the score, and the
// rules that turn a flight into a mission (gate passes, fuel, damage, landing).
import { clamp, v3, wrap360 } from './math.js';
import { heightAt } from './terrain.js';

export const SORTIE = {
  gateTime: 26, // seconds added per gate
  startTime: 62,
  gateRadius: 78,
  scorePerGate: 500,
  scorePerSecond: 12,
  landingBonus: 2500,
};

const WAYPOINTS = [
  [0, 1900, 320],
  [1150, 3050, 420],
  [2450, 3500, 560],
  [3500, 2950, 620],
  [4150, 1500, 520],
  [3350, 250, 430],
  [1900, -700, 360],
  [400, -1500, 210],
];

export const MISSION = {
  id: 'coastal-run',
  title: 'Coastal Run',
  objective: 'FLY THE GATES, THEN LAND AT KESTREL FIELD',
  briefing: 'Eight gates ring the island. Your clock is fuel: every gate you thread gives you more of it. Come back over the field, line up on runway 36 and put it down.',
};

/** The gate course, each ring levelled to a heading that faces the next leg. */
export function buildCourse() {
  const rings = [];
  for (let i = 0; i < WAYPOINTS.length; i += 1) {
    const [x, z, y] = WAYPOINTS[i];
    const next = WAYPOINTS[(i + 1) % WAYPOINTS.length];
    const heading = wrap360(Math.atan2(next[0] - x, next[1] - z) * (180 / Math.PI));
    rings.push({
      pos: v3(x, Math.max(y, heightAt(x, z) + 150), z),
      radius: SORTIE.gateRadius + (i % 2) * 10,
      heading,
      index: i,
      active: i === 0,
      passed: false,
    });
  }
  return rings;
}

export class Mission {
  constructor() {
    this.rings = buildCourse();
    this.gateIndex = 0;
    this.timeLeft = SORTIE.startTime;
    this.elapsed = 0;
    this.score = 0;
    this.state = 'flying'; // flying | downed | complete
    this.landed = false;
    this.best = 0;
    this.lastPass = -99;
    this.combo = 0;
  }

  get nextRing() {
    return this.gateIndex < this.rings.length ? this.rings[this.gateIndex] : null;
  }

  get gateCount() {
    return this.rings.length;
  }

  /** Advances the clock and tests the aircraft against the active gate. */
  update(dt, plane, events) {
    if (this.state !== 'flying') return;
    this.elapsed += dt;
    this.timeLeft -= dt;
    this.score += SORTIE.scorePerSecond * dt * (0.5 + plane.throttle);
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.state = 'downed';
      events.push({ text: 'OUT OF TIME', color: 'rgba(255,120,100,0.95)', big: true });
      return;
    }
    const ring = this.nextRing;
    if (ring) {
      const dx = plane.pos.x - ring.pos.x;
      const dy = plane.pos.y - ring.pos.y;
      const dz = plane.pos.z - ring.pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < ring.radius * 0.95) {
        ring.passed = true;
        ring.active = false;
        this.gateIndex += 1;
        const next = this.nextRing;
        if (next) next.active = true;
        this.timeLeft = Math.min(96, this.timeLeft + SORTIE.gateTime);
        this.score += SORTIE.scorePerGate;
        this.combo = this.elapsed - this.lastPass < 18 ? this.combo + 1 : 1;
        this.lastPass = this.elapsed;
        events.push({
          text: `GATE ${this.gateIndex}/${this.rings.length}  +${SORTIE.scorePerGate}${this.combo > 1 ? `  x${this.combo}` : ''}`,
          color: 'rgba(255,214,120,0.98)',
          big: false,
        });
        if (this.gateIndex >= this.rings.length) {
          events.push({ text: 'COURSE CLEARED — RETURN TO KESTREL FIELD', color: 'rgba(150,255,190,0.98)', big: true });
        }
      }
    }
    // Landing: on the runway after the course, or any runway touch that stops.
    if (this.gateIndex >= this.rings.length && plane.onGround && plane.speed < 32 && Math.abs(plane.pos.x) < 34) {
      this.state = 'complete';
      this.landed = true;
      this.score += SORTIE.landingBonus + Math.max(0, this.timeLeft) * 40;
      events.push({ text: 'TOUCHDOWN — SORTIE COMPLETE', color: 'rgba(150,255,190,0.98)', big: true });
      if (this.score > this.best) this.best = this.score;
    }
  }
}
