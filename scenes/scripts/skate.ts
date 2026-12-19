import { defineScript, object, setEnabled, playSound, Obj } from 'threefold/runtime';
const tricks = ['ollie', 'kickflip', 'heelflip', 'shove'];
const prompts = ['ready', 'air', 'catch_now', 'caught', 'miss', 'land', 'complete', 'start_line', 'broken', 'done', 'perfect'];
type Deck = Obj<{ line: number[] },
  { challenge: boolean; progress: number; breaks: number; catchable: boolean; perfect: boolean; air: boolean; trick: string; landed: boolean; score: number }>;
let startX = 0,
  startY = 0,
  tracking = false,
  time = 0,
  index = 0,
  caught = false,
  catchTime = 0,
  landing = 0,
  lean = 0;
const stamps: boolean[] = [];
function prompt(id: string) {
  for (const name of prompts) setEnabled(object(name)!, name === id);
}
function goals(self: Deck) {
  for (let i = 0; i < 4; i++) {
    setEnabled(object('goal' + i)!, self.state.challenge && i === self.state.progress);
    setEnabled(object('stamp' + i)!, stamps[i]);
  }
}
function reset(self: Deck) {
  self.state.progress = self.state.breaks = 0;
  self.state.challenge = self.state.catchable = self.state.perfect = false;
  self.state.air = false;
  self.state.trick = '';
  self.state.score = 0;
  self.state.landed = false;
  time = 0;
  tracking = false;
  caught = false;
  lean = landing = 0;
  go.set_position(self.base_pos, self.go);
  go.set_rotation(self.base_rot, self.go);
  go.set_scale(1, object('contact')!.go);
  for (let i = 0; i < 4; i++) {
    stamps[i] = false;
  }
  goals(self);
  prompt('ready');
}
function launch(self: Deck, trick: number) {
  tracking = false;
  index = trick;
  const s = self.state;
  s.trick = tricks[index];
  s.air = true;
  s.catchable = s.perfect = s.landed = false;
  time = landing = 0;
  caught = false;
  playSound('pop', { speed: 1 + index * .025 });
  prompt('air');
}
const duration = 1.55;
export default defineScript<Deck['props'], Deck['state']>({
  init: reset,
  onInput(self, key, action) {
    const s = self.state;
    if (key === hash('restart') && action.pressed) return reset(self);
    if (action.pressed && (key === hash('use') || key === hash('catch'))) {
      if (s.air) {
        if (s.catchable) {
          s.catchable = false;
          caught = true;
          catchTime = time;
          s.perfect = math.abs(time / duration - .72) < .077;
          playSound('catch', { speed: s.perfect ? 1.19 : 1 });
          prompt(s.perfect ? 'perfect' : 'caught');
        }
        return;
      }
      if (s.progress === 4) return reset(self);
      if (s.score === 4 && !s.challenge) {
        s.challenge = true;
        for (let i = 0; i < 4; i++) stamps[i] = false;
        goals(self);
        prompt('start_line');
        return;
      }
    }
    if (s.air || (s.score === 4 && !s.challenge) || s.progress === 4) return;
    if (key !== hash('use')) {
      if (action.pressed)
        for (let i = 0; i < tricks.length; i++)
          if (key === hash(tricks[i])) { lean = .16; launch(self, i); return; }
      return;
    }
    const x = action.x ?? 0, y = action.y ?? 0;
    if (action.pressed) {
      landing = lean = 0;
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
    launch(self, math.abs(dx) > math.abs(dy) ? (dx < 0 ? 1 : 2) : dy > 0 ? 0 : 3);
  },
  update(self, dt) {
    const s = self.state;
    if (!s.air) {
      if (landing <= 0) return;
      landing = math.max(0, landing - dt);
      const u = 1 - landing / 0.32;
      // A missed catch rolls over the front truck. A clean one barely rebounds.
      const rock = (caught ? 0.04 : -0.21) * math.sin(2 * math.pi * u) * (1 - u) * (1 - u);
      const bounce = (caught ? 0.012 : 0.035) * math.sin(math.pi * u) * (1 - u);
      go.set_rotation(vmath.quat_rotation_z(rock), self.go);
      go.set_position(self.base_pos.add(vmath.vector3(0, bounce + 0.245 * math.abs(math.sin(rock)), 0)), self.go);
      return;
    }
    const previous = time;
    time += dt;
    const t = math.min(1, time / duration);
    if (previous < 0.55 * duration && t >= 0.55) {
      s.catchable = true;
      prompt('catch_now');
    }
    // Carry angular velocity through the apex and ease into the grip-side catch.
    const phase = math.min(1, t / 0.71);
    const turn = phase * phase * (3 - 2 * phase) * math.pi * 2;
    // A catch levels the board for landing. An uncaught deck rocks onto
    // the front truck, then settles back onto all four wheels.
    const level = caught ? math.min(1, (time - catchTime) / 0.22) : 0;
    const settle = 1 - level * level * (3 - 2 * level);
    const pitch = math.sin(t * math.pi * 2) * 0.32 * settle + lean * math.max(0, 1 - t * 6);
    const roll = index === 1 ? -turn : index === 2 ? turn : 0;
    const spin = index === 3 ? turn : 0;
    go.set_rotation(
      vmath.quat_rotation_y(spin).mul(vmath.quat_rotation_z(pitch)).mul(vmath.quat_rotation_x(roll)),
      self.go,
    );
    const height = 1.08 * t * (1 - t);
    const contact = object('contact')!;
    go.set_scale(vmath.vector3(1 - height, 1, 1 - height * 1.6), contact.go);
    go.set_rotation(vmath.quat_rotation_y(spin), contact.go);
    go.set_position(
      self.base_pos.add(
        vmath.vector3(0, height + 0.245 * math.sin(lean) * math.max(0, 1 - t * 6), 0),
      ),
      self.go,
    );
    if (t < 1) return;
    s.air = false;
    landing = 0.32;
    s.landed = caught;
    s.catchable = false;
    playSound(caught ? 'wheels' : 'bail', { speed: s.perfect ? 1.1 : 1 });
    if (s.challenge) {
      const correct = caught && index === self.props.line[s.progress];
      if (correct) {
        stamps[index] = true;
        s.progress++;
      } else {
        s.breaks++;
        s.progress = 0;
        for (let i = 0; i < 4; i++) stamps[i] = false;
      }
      goals(self);
      prompt(s.progress === 4 ? 'done' : correct ? 'land' : 'broken');
      return;
    }
    if (caught && !stamps[index]) {
      stamps[index] = true;
      s.score++;
      setEnabled(object('stamp' + index)!, true);
    }
    prompt(s.score === 4 ? 'complete' : caught ? 'land' : 'miss');
  },
});
