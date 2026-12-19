import { defineScript, object, setEnabled, Obj } from 'threefold/runtime';
const tricks = ['ollie', 'kickflip', 'heelflip', 'shove'];
const prompts = ['ready', 'air', 'catch_now', 'caught', 'miss', 'land', 'complete'];
type Deck = Obj<{}, { air: boolean; trick: string; landed: boolean; score: number }>;
let startX = 0,
  startY = 0,
  tracking = false,
  time = 0,
  index = 0,
  caught = false,
  lean = 0;
const stamps: boolean[] = [];
function prompt(id: string) {
  for (const name of prompts) setEnabled(object(name)!, name === id);
}
function reset(self: Deck) {
  self.state.air = false;
  self.state.trick = '';
  self.state.score = 0;
  self.state.landed = false;
  time = 0;
  tracking = false;
  caught = false;
  lean = 0;
  for (let i = 0; i < 4; i++) {
    stamps[i] = false;
    setEnabled(object('stamp' + i)!, false);
  }
  prompt('ready');
}
const duration = 1.55;
export default defineScript<Deck['props'], Deck['state']>({
  init: reset,
  onInput(self, key, action) {
    if (key !== hash('use')) return;
    const s = self.state;
    const x = action.x ?? 0,
      y = action.y ?? 0;
    if (action.pressed) {
      if (s.air) {
        if (time >= 0.55 * duration && !caught) {
          caught = true;
          prompt('caught');
        }
        return;
      }
      if (s.score === 4) return reset(self);
      startX = x;
      startY = y;
      tracking = true;
    }
    if (!tracking) return;
    const dx = x - startX,
      dy = y - startY;
    if (!action.released) {
      // Tip about the rear axle as the finger loads the tail.
      lean = math.min(0.24, math.sqrt(dx * dx + dy * dy) * 0.00072);
      go.set_rotation(vmath.quat_rotation_z(lean), self.go);
      go.set_position(self.base_pos.add(vmath.vector3(0, 0.245 * math.sin(lean), 0)), self.go);
      return;
    }
    tracking = false;
    if (dx * dx + dy * dy < 44 * 44) {
      go.set_position(self.base_pos, self.go);
      go.set_rotation(self.base_rot, self.go);
      return;
    }
    index = math.abs(dx) > math.abs(dy) ? (dx < 0 ? 1 : 2) : dy > 0 ? 0 : 3;
    s.trick = tricks[index];
    s.air = true;
    s.landed = false;
    time = 0;
    caught = false;
    prompt('air');
  },
  update(self, dt) {
    const s = self.state;
    if (!s.air) return;
    const previous = time;
    time += dt;
    const t = math.min(1, time / duration);
    if (previous < 0.55 * duration && t >= 0.55) prompt('catch_now');
    const turn = math.min(1, t / 0.71) * math.pi * 2;
    // A catch levels the board for landing. An uncaught deck rocks onto
    // the front truck, then settles back onto all four wheels.
    const settle = caught ? math.max(0, 1 - (t - 0.55) / 0.21) : 1;
    const pitch = math.sin(t * math.pi * 2) * 0.32 * settle + lean * math.max(0, 1 - t * 6);
    const roll = index === 1 ? -turn : index === 2 ? turn : 0;
    const spin = index === 3 ? turn : 0;
    go.set_rotation(
      vmath.quat_rotation_y(spin).mul(vmath.quat_rotation_z(pitch)).mul(vmath.quat_rotation_x(roll)),
      self.go,
    );
    go.set_position(
      self.base_pos.add(
        vmath.vector3(0, 1.08 * t * (1 - t) + 0.245 * math.sin(lean) * math.max(0, 1 - t * 6), 0),
      ),
      self.go,
    );
    if (t < 1) return;
    s.air = false;
    s.landed = caught;
    if (caught && !stamps[index]) {
      stamps[index] = true;
      s.score++;
      setEnabled(object('stamp' + index)!, true);
    }
    prompt(s.score === 4 ? 'complete' : caught ? 'land' : 'miss');
  },
});
