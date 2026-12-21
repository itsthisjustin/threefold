// Animation and contact share one clock. The render code can sample a
// strike at any frame rate without deciding when that strike deals damage.
import { clipFrame, type FrameRange } from 'threefold/stdlib/atlas';

export type Library = Record<string, FrameRange>;
export const attackTime = 0.36;
export const dashTime = 0.185;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function hitWindow(kind: string, t: number) {
  return kind === 'thrust' ? t >= 0.32 && t < 0.81 : t >= 0.22 && t < 0.76;
}

export function footPose(
  clips: Library,
  elapsed: number,
  grounded: boolean,
  speed: number,
  vy: number,
  stride: number,
  landing: number,
  dash: number
) {
  if (dash > 0) return clipFrame(clips.dash, 1 - dash / dashTime);
  if (!grounded) return vy < 0 ? clipFrame(clips.rise, 1 + vy / 312) : clipFrame(clips.fall, vy / 296);
  if (landing > 0) return clipFrame(clips.land, 1 - landing / 0.15);
  if (Math.abs(speed) > 12) return clipFrame(clips.run, stride, true);
  return clipFrame(clips.idle, elapsed * 0.85, true);
}

export type Spawn = {
  x: number;
  y: number;
  left: boolean;
  kind: string;
  first: number;
  phase: number;
  speed: number;
};
export function foe(spawn: Spawn) {
  return {
    x: spawn.x,
    y: spawn.y,
    turn: spawn.left ? 1 : -1,
    health: spawn.kind === 'guard' ? 2 : 1,
    stun: 0,
    hit: -1,
    swing: -1,
    knock: 0,
    stride: spawn.phase,
    charge: -1,
    rest: 0,
    dangerous: false,
    pose: spawn.first,
  };
}
export type Foe = ReturnType<typeof foe>;

// Guards plant their feet before extending the spear. Hounds crouch
// before a spring. Neither can reverse in the middle of a committed attack.
export function patrol(
  a: Foe,
  spawn: Spawn,
  clips: Library,
  elapsed: number,
  dt: number,
  approach: boolean,
  target: number,
  floor: number,
  lo: number,
  hi: number
) {
  const bat = spawn.kind === 'bat',
    guard = spawn.kind === 'guard';
  const phase = elapsed + spawn.phase;
  const dx = (approach ? target : spawn.x + 10 * Math.sin(phase * 1.6)) - a.x;
  a.dangerous = false;
  a.rest = Math.max(0, a.rest - dt);
  if (a.stun > 0) {
    a.stun = Math.max(0, a.stun - dt);
    a.x = clamp(a.x + 54 * a.knock * dt, lo, hi);
    a.pose = clipFrame(clips.guardHit, 1 - a.stun / 0.31);
    return;
  }
  const distance = Math.abs(dx);
  const distanceToStop = approach ? (guard ? 30 : bat ? 2 : 8) : 0;
  if (a.charge < 0 && distance > 1 && approach) a.turn = dx > 0 ? 1 : -1;
  if (approach && !bat && a.charge < 0 && a.rest === 0 && distance < (guard ? 47 : 71)) a.charge = 0;
  const before = a.x;
  if (a.charge >= 0) {
    a.charge += dt;
    if (guard) {
      const u = a.charge / 0.59;
      if (u > 0.36 && u < 0.57) a.x += a.turn * 32 * dt;
      a.pose = clipFrame(clips.jab, u);
      a.dangerous = u >= 0.4 && u < 0.7;
      if (u >= 1) {
        a.charge = -1;
        a.rest = 0.48;
      }
    } else if (a.charge < 0.18) {
      a.pose = clipFrame(clips.crouch, a.charge / 0.18);
    } else {
      const u = Math.min(1, (a.charge - 0.18) / 0.385);
      a.x += a.turn * dt * spawn.speed * (1.6 + 1.1 * Math.sin(Math.PI * u));
      a.y = spawn.y - 13 * Math.sin(u * Math.PI);
      a.pose = clipFrame(clips.pounce, u);
      a.dangerous = u > 0.08 && u < 0.96;
      if (u >= 1) {
        a.charge = -1;
        a.rest = 0.36;
      }
    }
  } else {
    const advance = Math.min(dt * spawn.speed, Math.max(0, distance - distanceToStop));
    a.x += Math.sign(dx) * advance;
    if (bat) {
      const dive = approach ? Math.max(0, Math.sin(phase * (2.49 + spawn.speed * 0.013))) : 0;
      const goal = spawn.y + 6 * Math.sin(phase * 5) + (floor - 29 - spawn.y) * dive * dive;
      a.y += (goal - a.y) * (1 - Math.exp(-21 * dt));
      const u = clamp((a.y - spawn.y) / (floor - 29 - spawn.y), 0, 1);
      a.pose = u > 0.29 ? clipFrame(clips.dive, u) : clipFrame(clips.flap, phase * 1.92, true);
      a.dangerous = u > 0.34;
    } else if (guard) {
      a.stride += Math.abs(a.x - before) / 34;
      a.pose =
        advance > 0.04 ? clipFrame(clips.march, a.stride, true) : clipFrame(clips.brace, phase * 1.1, true);
    } else {
      a.stride += Math.abs(a.x - before) / 29;
      a.pose =
        advance > 0.04
          ? clipFrame(clips.gallop, a.stride, true)
          : clipFrame(clips.crouch, phase * 1.45, true);
      a.y = spawn.y - (advance > 0.04 ? 3 * Math.max(0, Math.sin(a.stride * 6.283)) : 0);
    }
  }
  a.x = clamp(a.x, lo, hi);
}
