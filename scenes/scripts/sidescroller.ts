import { defineScript, object, Obj, setEnabled } from 'threefold/runtime';
import { outcome, progress } from './round';

type Ranger = Obj<
  { unit: number },
  { x: number; feet: number; vy: number; defeated: number; done: boolean; strike: number; cleared: number }
>;
const enemy = (i: number) => object('enemy' + i)!;
const hits: number[] = [], knock: number[] = [];
let left = false, right = false, grounded = true;
let elapsed = 0, facing = 1, velocity = 0, stride = 0, landing = 0;
let grace = 0, queued = 0;

function reset(self: Ranger) {
  left = right = false;
  grounded = true;
  facing = 1;
  elapsed = velocity = stride = landing = queued = 0;
  grace = 0.1;
  progress(0, 7);
  go.set_rotation(self.base_rot, self.go);
  go.set_scale(1, self.go);
  const s = self.state;
  s.x = 260;
  s.feet = 256;
  s.vy = s.defeated = s.cleared = s.strike = 0;
  s.done = false;
  for (let i = 0; i < 7; i++) {
    const foe = enemy(i);
    hits[i] = -1;
    go.set_position(foe.base_pos, foe.go);
    go.set_rotation(foe.base_rot, foe.go);
    go.set_scale(1, foe.go);
    setEnabled(foe, true);
  }
  go.set_position(self.base_pos, self.go);
  setEnabled(object('slash')!, false);
  outcome('playing');
}

// Integrate a short ballistic arc before retiring the sprite. A struck foe
// immediately stops dealing damage even while the last hit is resolving.
function reactions(self: Ranger, dt: number) {
  for (let i = 0; i < 7; i++) {
    if (hits[i] < 0 || hits[i] >= 1) continue;
    const foe = enemy(i);
    const t = math.min(1, hits[i] + dt / 0.43);
    const delta = t - hits[i];
    hits[i] = t;
    const unit = self.props.unit;
    const rise = delta * (91 - 112 * (2 * t - delta));
    go.set_position(go.get_position(foe.go).add(vmath.vector3(43 * knock[i] * delta * unit, rise * unit, 0)), foe.go);
    go.set_rotation(vmath.quat_rotation_z(-knock[i] * t * 1.65), foe.go);
    go.set_scale(math.max(0.02, 1 - t * t), foe.go);
    if (t === 1) {
      setEnabled(foe, false);
      self.state.cleared++;
      if (self.state.cleared === 7 && self.state.feet <= 360) outcome('won');
    }
  }
}

export default defineScript<Ranger['props'], Ranger['state']>({
  init: reset,
  onInput(self, key, action) {
    const s = self.state;
    if (key === hash('flashlight') && action.pressed) return reset(self);
    if (s.done) return;
    if (key === hash('right')) right = !action.released;
    if (key === hash('left')) left = !action.released;
    if (!action.pressed) return;
    if (key === hash('forward')) queued = 0.12;
    if (key === hash('use')) s.strike = 0.24;
  },
  update(self, dt) {
    const s = self.state, unit = self.props.unit;
    reactions(self, dt);
    if (s.done && s.defeated < 7) return;
    elapsed += dt;
    const dx = s.done ? 0 : (right ? 1 : 0) - (left ? 1 : 0);
    if (dx !== 0) facing = dx;
    const turn = vmath.quat_rotation_y(facing < 0 ? math.pi : 0);
    velocity += (dx * 155 - velocity) * (1 - math.exp(-24 * dt));
    // Allow a jump just after leaving a ledge or just before touching down.
    if (queued > 0 && grace > 0) {
      s.vy = -310;
      grounded = false;
      queued = grace = landing = 0;
    }
    queued = math.max(0, queued - dt);
    const prev = s.feet;
    s.x = math.max(28, math.min(610, s.x + velocity * dt));
    s.feet += (s.vy + 280 * dt) * dt;
    s.vy += 560 * dt;
    const floor = s.x < 298 ? 256 : s.x > 362 ? 232 : 500;
    landing = math.max(0, landing - dt);
    if (prev <= floor && s.feet >= floor) {
      if (!grounded) landing = 0.16;
      grounded = true;
      grace = 0.1;
      s.feet = floor;
      s.vy = 0;
    } else {
      grounded = false;
      grace = math.max(0, grace - dt);
    }
    stride += math.abs(velocity) * dt * 0.18;
    const run = grounded ? math.abs(velocity) / 155 : 0;
    const bob = 2.5 * run * math.abs(math.sin(stride));
    const squash = 0.12 * math.sin(math.pi * landing / 0.16);
    const offset = vmath.vector3((s.x - 260) * unit, (256 - s.feet + bob - 19 * squash) * unit, 0);
    go.set_scale(vmath.vector3(1 + squash * 0.4, 1 - squash, 1), self.go);
    go.set_rotation(turn.mul(vmath.quat_rotation_z(-0.06 * run)), self.go);
    go.set_position(self.base_pos.add(offset), self.go);
    const slash = object('slash')!;
    if (slash.disabled === (s.strike > 0)) setEnabled(slash, s.strike > 0);
    if (s.strike > 0) {
      const phase = 1 - s.strike / 0.24;
      const reach = (43 + 14 * math.sin(phase * math.pi)) * facing;
      go.set_rotation(turn.mul(vmath.quat_rotation_z(0.42 - phase * 0.84)), slash.go);
      go.set_position(slash.base_pos.add(offset).add(vmath.vector3((reach - 54) * unit, (10 - 20 * phase) * unit, 0)), slash.go);
    }
    let dead = s.feet > 360;
    for (let i = 0; i < 7; i++) {
      if (hits[i] >= 0) continue;
      const foe = enemy(i);
      const x = 320 + foe.base_pos.x / unit - s.x;
      const hover = i < 3 ? 4 * math.sin(elapsed * 4 + 2 * i) : 0;
      if (i < 3) go.set_position(foe.base_pos.add(vmath.vector3(0, hover * unit, 0)), foe.go);
      const y = 180 - foe.base_pos.y / unit - hover - (s.feet - 19);
      if (s.strike > 0 && math.abs(x) < 80 && math.abs(y) < 45) {
        hits[i] = 0;
        knock[i] = x < 0 ? -1 : 1;
        s.defeated++;
        progress(s.defeated, 7);
      } else if (math.abs(x) < 17 && math.abs(y) < 21) dead = true;
    }
    s.strike = math.max(0, s.strike - dt);
    if (!s.done && (dead || s.defeated === 7)) {
      s.done = true;
      if (dead) outcome('lost');
    }
  },
});
