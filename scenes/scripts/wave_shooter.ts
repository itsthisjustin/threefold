import { defineScript, object, Obj, setEnabled, setLight } from 'threefold/runtime';
import { outcome, progress } from './round';

type Survivor = Obj<{ count: number }, { active: boolean; done: boolean; kills: number }>;
const zombie = (i: number) => object('zombie' + i)!;
let right = 0,
  forward = 0,
  elapsed = 0,
  flash = 0;
function muzzle(on: boolean) {
  setEnabled(object('flash')!, on);
  setLight('muzzle', on ? 18 : 0);
}
function reset(self: Survivor) {
  right = 0;
  forward = 0;
  flash = 0;
  elapsed = 0;
  progress(0, self.props.count);
  self.state.active = false;
  self.state.done = false;
  self.state.kills = 0;
  for (let i = -1; i < self.props.count; i++) {
    const actor = i === -1 ? self : zombie(i);
    setEnabled(actor, true);
    go.set_position(actor.base_pos, actor.go);
    go.set_rotation(actor.base_rot, actor.go);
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
    if (key === hash('left')) right = action.released ? 0 : -1;
    if (key === hash('right')) right = action.released ? 0 : 1;
    if (key === hash('forward')) forward = action.released ? 0 : 1;
    if (key === hash('back')) forward = action.released ? 0 : -1;
    if (right !== 0 || forward !== 0) s.active = true;
    if (key !== hash('use') || !action.pressed) return;
    s.active = true;
    let nearest = 100,
      target = -1;
    const pos = go.get_position(self.go);
    for (let i = 0; i < self.props.count; i++) {
      const foe = zombie(i);
      if (foe.disabled) continue;
      const distance = vmath.length(go.get_position(foe.go).sub(pos));
      if (distance < nearest) {
        nearest = distance;
        target = i;
      }
    }
    if (target < 0) return;
    const foe = zombie(target);
    const dir = go.get_position(foe.go).sub(pos);
    go.set_rotation(vmath.quat_rotation_y(math.atan2(dir.x, dir.z)), self.go);
    setEnabled(foe, false);
    s.kills++;
    progress(s.kills, self.props.count);
    muzzle(true);
    flash = 0.15;
    if (s.kills === self.props.count) {
      s.done = true;
      outcome('won');
    }
  },
  update(self, dt) {
    if (flash > 0) {
      flash -= dt;
      if (flash <= 0) muzzle(false);
    }
    const s = self.state;
    if (!s.active || s.done) return;
    const pos = go.get_position(self.go);
    elapsed += dt;
    const speed = right !== 0 && forward !== 0 ? 1.5 : 2.12;
    pos.x = math.max(-2.15, math.min(3.25, pos.x + (right - forward) * dt * speed));
    pos.z = math.max(-1.22, math.min(1.55, pos.z - (right + forward) * dt * speed));
    go.set_position(pos, self.go);
    for (let i = 0; i < self.props.count; i++) {
      const foe = zombie(i);
      if (foe.disabled) continue;
      const from = go.get_position(foe.go);
      const dir = pos.sub(from);
      if (vmath.length(dir) < 0.57) {
        s.done = true;
        outcome('lost');
        return;
      }
      const next = from.add(vmath.normalize(dir).mul(dt * (0.53 + 0.07 * (i % 4))));
      const gait = math.sin(elapsed * (5 + i % 3) + i);
      next.y = (math.abs(next.z) > 4.13 ? 0.18 : 0) + 0.046 * math.abs(gait);
      go.set_position(next, foe.go);
      go.set_rotation(vmath.quat_rotation_y(math.atan2(dir.x, dir.z)).mul(vmath.quat_rotation_z(0.058 * gait)), foe.go);
    }
  },
});
