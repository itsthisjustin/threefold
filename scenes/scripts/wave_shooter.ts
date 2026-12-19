import { defineScript, object, Obj, setEnabled, setLight } from 'threefold/runtime';
import { outcome, progress } from './round';

type Survivor = Obj<{ count: number }, { active: boolean; done: boolean; kills: number; grounded: number }>;
const zombie = (i: number) => object('zombie' + i)!;
const joint = (id: string, part: string) => object(id + part)!.go;
const fallen: number[] = [];
const duration = 0.62;
const impact = 0.76;
let left = false, right = false, forward = false, back = false;
let vx = 0, vz = 0, elapsed = 0, flash = 0, stride = 0;

function muzzle(on: boolean) {
  setEnabled(object('flash')!, on);
  setLight('muzzle', on ? 18 : 0);
}

// The root and contact shadow stay on the pavement. The body pivots at the
// feet, the legs give way and the reaching arms drop alongside the torso.
function pose(id: string, step: number, tilt: number, lift: number, drop: number) {
  const body = joint(id, 'Body');
  go.set_position(vmath.vector3(0, lift, 0), body);
  go.set_rotation(vmath.quat_rotation_x(tilt).mul(vmath.quat_rotation_z(0.09 * step)), body);
  go.set_rotation(vmath.quat_rotation_x(step), joint(id, 'Left'));
  go.set_rotation(vmath.quat_rotation_x(-step), joint(id, 'Right'));
  go.set_rotation(vmath.quat_rotation_x(drop), joint(id, 'ArmL'));
  go.set_rotation(vmath.quat_rotation_x(drop * 0.91), joint(id, 'ArmR'));
}

function reset(self: Survivor) {
  left = right = forward = back = false;
  vx = vz = elapsed = flash = stride = 0;
  const s = self.state;
  s.active = s.done = false;
  s.kills = s.grounded = 0;
  progress(0, self.props.count);
  for (let i = -1; i < self.props.count; i++) {
    const actor = i === -1 ? self : zombie(i);
    if (i >= 0) fallen[i] = -1;
    go.set_position(actor.base_pos, actor.go);
    go.set_rotation(actor.base_rot, actor.go);
    pose(i === -1 ? 'survivor' : 'zombie' + i, 0, 0, 0, 0);
  }
  muzzle(false);
  outcome('playing');
}

export default defineScript<Survivor['props'], Survivor['state']>({
  init: reset,
  onInput(self, key, action) {
    if (key === hash('flashlight') && action.pressed) return reset(self);
    const s = self.state;
    if (s.done) return;
    if (key === hash('left')) left = !action.released;
    if (key === hash('right')) right = !action.released;
    if (key === hash('forward')) forward = !action.released;
    if (key === hash('back')) back = !action.released;
    if (left || right || forward || back) s.active = true;
    if (key !== hash('use') || !action.pressed) return;
    s.active = true;
    let nearest = 100, target = -1;
    const pos = go.get_position(self.go);
    for (let i = 0; i < self.props.count; i++) {
      if (fallen[i] >= 0) continue;
      const distance = vmath.length(go.get_position(zombie(i).go).sub(pos));
      if (distance < nearest) {
        nearest = distance;
        target = i;
      }
    }
    if (target < 0) return;
    const foe = zombie(target);
    const dir = go.get_position(foe.go).sub(pos);
    go.set_rotation(vmath.quat_rotation_y(math.atan2(dir.x, dir.z)), self.go);
    // Face the hit so the body falls away from the shooter.
    go.set_rotation(vmath.quat_rotation_y(math.atan2(-dir.x, -dir.z)), foe.go);
    fallen[target] = 0;
    s.kills++;
    progress(s.kills, self.props.count);
    muzzle(true);
    flash = 0.12;
    if (s.kills === self.props.count) s.done = true;
  },
  update(self, dt) {
    const s = self.state;
    if (!s.active || (s.done && s.grounded === s.kills && flash <= 0 && vx === 0 && vz === 0)) return;
    if (flash > 0) {
      flash = math.max(0, flash - dt);
      if (flash === 0) muzzle(false);
    }
    const pos = go.get_position(self.go);
    elapsed += dt;
    const x = (right ? 1 : 0) - (left ? 1 : 0);
    const y = (forward ? 1 : 0) - (back ? 1 : 0);
    const speed = s.done ? 0 : x !== 0 && y !== 0 ? 1.5 : 2.12;
    const response = 1 - math.exp(-16 * dt);
    vx += ((x - y) * speed - vx) * response;
    vz += (-(x + y) * speed - vz) * response;
    if (math.abs(vx) < 0.001) vx = 0;
    if (math.abs(vz) < 0.001) vz = 0;
    pos.x = math.max(-2.15, math.min(3.25, pos.x + vx * dt));
    pos.z = math.max(-1.22, math.min(1.55, pos.z + vz * dt));
    go.set_position(pos, self.go);
    const pace = math.sqrt(vx * vx + vz * vz);
    stride += pace * dt * 3.8;
    const step = math.sin(stride) * pace * 0.103;
    pose('survivor', step, -0.075 * flash / 0.12, 0.095 * step * step, 0);
    for (let i = 0; i < self.props.count; i++) {
      if (fallen[i] >= duration) continue;
      const foe = zombie(i);
      const from = go.get_position(foe.go);
      if (fallen[i] >= 0) {
        const previous = fallen[i];
        fallen[i] = math.min(duration, previous + dt);
        const t = fallen[i] / duration;
        const hit = math.min(1, t / impact);
        const fall = hit * (0.42 + 0.58 * hit);
        const bounce = math.sin(math.max(0, t - impact) * math.pi / (1 - impact));
        const push = 0.36 * (math.exp(-8 * previous) - math.exp(-8 * fallen[i]));
        const away = vmath.rotate(go.get_rotation(foe.go), vmath.vector3(0, 0, -push));
        go.set_position(from.add(away), foe.go);
        pose('zombie' + i, 0.29 * math.sin(hit * math.pi), -math.pi * 0.5 * fall + 0.06 * bounce,
          0.17 * fall + 0.03 * bounce, 1.03 * hit);
        if (fallen[i] === duration) {
          s.grounded++;
          if (s.grounded === self.props.count) outcome('won');
        }
        continue;
      }
      if (s.done) continue;
      const dir = pos.sub(from);
      if (vmath.length(dir) < 0.57) {
        s.done = true;
        outcome('lost');
        continue;
      }
      const next = from.add(vmath.normalize(dir).mul(dt * (0.53 + 0.07 * (i % 4))));
      const gait = math.sin(elapsed * (5 + i % 3) + i);
      const curb = math.max(0, math.min(1, (math.abs(next.z) - 4.03) / 0.2));
      next.y = 0.18 * curb;
      go.set_position(next, foe.go);
      const facing = vmath.quat_rotation_y(math.atan2(dir.x, dir.z));
      go.set_rotation(vmath.slerp(1 - math.exp(-10 * dt), go.get_rotation(foe.go), facing), foe.go);
      pose('zombie' + i, 0.22 * gait, 0.045 * gait, 0.027 * gait * gait, 0.09 * gait);
    }
  },
});
