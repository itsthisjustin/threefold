import { defineScript, object, Obj, setEnabled } from 'threefold/runtime';
import { outcome } from './round';

type Ranger = Obj<
  { unit: number },
  { x: number; feet: number; vy: number; defeated: number; done: boolean; strike: number }
>;
const enemy = (i: number) => object('enemy' + i)!;
let dx = 0;
function reset(self: Ranger) {
  dx = 0;
  const s = self.state;
  s.x = 260;
  s.feet = 256;
  s.vy = 0;
  s.defeated = 0;
  s.done = false;
  s.strike = 0;
  for (let i = 0; i < 7; i++) setEnabled(enemy(i), true);
  go.set_position(self.base_pos, self.go);
  setEnabled(object('slash')!, false);
  outcome('playing');
}
export default defineScript<Ranger['props'], Ranger['state']>({
  init: reset,
  onInput(self, key, action) {
    const s = self.state;
    if (key === hash('flashlight') && action.pressed) return reset(self);
    if (s.done) return;
    if (key === hash('right')) dx = action.released ? 0 : 1;
    if (key === hash('left')) dx = action.released ? 0 : -1;
    if (!action.pressed) return;
    if (key === hash('forward') && s.vy === 0) s.vy = -310;
    if (key === hash('use')) s.strike = 0.24;
  },
  update(self, dt) {
    const s = self.state,
      unit = self.props.unit;
    if (s.done) return;
    const prev = s.feet;
    s.x = math.max(28, math.min(610, s.x + dx * 155 * dt));
    s.vy += 560 * dt;
    s.feet += s.vy * dt;
    const floor = s.x < 298 ? 256 : s.x > 362 ? 232 : 500;
    if (prev <= floor && s.feet >= floor) {
      s.feet = floor;
      s.vy = 0;
    }
    const offset = vmath.vector3((s.x - 260) * unit, (256 - s.feet) * unit, 0);
    go.set_position(self.base_pos.add(offset), self.go);
    const slash = object('slash')!;
    if (slash.disabled === s.strike > 0) setEnabled(slash, s.strike > 0);
    go.set_position(slash.base_pos.add(offset), slash.go);
    let dead = s.feet > 360;
    for (let i = 0; i < 7; i++) {
      const foe = enemy(i);
      if (foe.disabled) continue;
      const x = 320 + foe.base_pos.x / unit - s.x;
      const y = 180 - foe.base_pos.y / unit - (s.feet - 19);
      if (s.strike > 0 && math.abs(x) < 80 && math.abs(y) < 45) {
        setEnabled(foe, false);
        s.defeated++;
      } else if (math.abs(x) < 17 && math.abs(y) < 21) dead = true;
    }
    s.strike = math.max(0, s.strike - dt);
    if (dead || s.defeated === 7) {
      s.done = true;
      outcome(dead ? 'lost' : 'won');
    }
  },
});
