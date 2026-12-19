import { inputMethod, InputMethod } from 'threefold/stdlib/input';
import { setFrame } from 'threefold/stdlib/atlas';
import { defineScript, object, meshes, save, setCamera, setEnabled, playSound, Obj } from 'threefold/runtime';
import { pickingFrame, screenPoint } from 'threefold/stdlib/picking';
import { pointerInput, Contact } from 'threefold/stdlib/pointer';

const tricks = ['ollie', 'kickflip', 'heelflip', 'shove', 'tre'];
const pointer = pointerInput();
const method = inputMethod();
const prompts = ['ready', 'air', 'catch_now', 'caught', 'miss', 'land', 'complete', 'start_line', 'broken', 'done', 'perfect', 'pin', 'flick', 'retry_pin', 'tre_land'];
type Label = { id:string; x:number; y:number; w:number; depth:number; prompts:boolean };
type Deck = Obj<{ line:number[]; labels:Label[]; view:{eye:number[]; target:number[]; fov:number} },
  { method:InputMethod; stamps:boolean[]; portrait:boolean; bonus: boolean; pinned: boolean; loaded: boolean; challenge: boolean; progress: number; breaks: number; catchable: boolean; perfect: boolean; air: boolean; trick: string; landed: boolean; score: number }>;
let startX = 0,
  startY = 0,
  tracking = false,
  primary = 0,
  rear = 0, front = 0, tailX = 0, tailY = 0, noseY = 0,
  time = 0,
  index = 0,
  caught = false,
  catchTime = 0,
  landing = 0,
  lean = 0;
let aspect = 0, resized = false;
const vec = (p:number[]) => vmath.vector3(p[0],p[1],p[2]);

// The board keeps its horizontal framing on phones. Reflow the trick
// cards on a second row and leave the lower quarter free for the thumbs.
function layout(self:Deck) {
  const [width,height] = window.get_size();
  resized = width <= 0 || height <= 0;
  if (resized || aspect === width/height) return;
  if (aspect > 0) cancelGesture(self);
  aspect = width/height;
  const narrow = aspect < 1.18;
  self.state.portrait = aspect < 1;
  const view = self.props.view;
  const tangent = math.tan(math.rad(view.fov)/2);
  const fov = 2*math.atan(tangent*math.max(1,1.52/aspect));
  const camera = {eye:vec(view.eye), target:vec(view.target), fov};
  setCamera(camera);
  const lens = pickingFrame(camera,aspect);
  for (const label of self.props.labels) {
    const node = object(label.id)!;
    let u = label.x/1280, v = 1-label.y/720;
    let size = math.min(1,aspect*720/1280);
    if (narrow) {
      const unit = math.min(1/720,aspect/640);
      size = math.min(1.16,590/label.w)*720*unit;
      if (label.y < 100) {
        if (label.x < 550) {
          u = label.x < 250 ? .245 : .715;
          v = 1-58*unit;
        } else {
          u = .143 + (label.x-646)/151*.238;
          v = 1-124*unit;
          size = .99*720*unit;
        }
      } else if (label.id === 'left_pad' || label.id === 'right_pad') {
        u = label.id === 'left_pad' ? .255 : .745;
        v = .113;
      } else v = self.state.portrait ? math.min(.26, .32-.12*aspect) : .095;
    }
    const p = screenPoint(lens,u,v,label.depth);
    go.set_position(vmath.vector3(p.x,p.y,p.z),node.go);
    go.set_scale(size*lens.height/(2*tangent),node.go);
  }
  updatePrompts(self);
  goals(self);
}

function updatePrompts(self:Deck) {
  const next = method.read(self.state.portrait ? 'touch' : 'keys');
  if (next === self.state.method) return;
  self.state.method = next;
  const row = next === 'keys' ? 0 : next === 'touch' ? 1 : 2;
  for (const label of self.props.labels) {
    if (label.prompts) setFrame(meshes(object(label.id)!)[0].url, 1, 3, row, 0);
  }
  pads(self);
}

function pads(self:Deck) {
  const show = self.state.portrait && self.state.method === 'touch' && !self.state.air && self.state.score < 4 && !self.state.challenge;
  setEnabled(object('left_pad')!,show);
  setEnabled(object('right_pad')!,show);
}
function prompt(id: string) {
  for (const name of prompts) setEnabled(object(name)!, name === id);
}
function goals(self: Deck) {
  pads(self);
  const bonus = !self.state.challenge && !self.state.bonus;
  setEnabled(object('bonus')!, bonus);
  setEnabled(object('tre_stamp')!, !self.state.challenge && self.state.bonus);
  for (let i = 0; i < 4; i++) {
    setEnabled(object('goal' + i)!, self.state.challenge && i === self.state.progress);
    setEnabled(object('stamp' + i)!, self.state.stamps[i]);
  }
}
function reset(self: Deck) {
  aspect = 0;
  pointer.clear();
  self.state.pinned = self.state.loaded = self.state.bonus = false;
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
  self.state.stamps = [false,false,false,false];
  layout(self);
  prompt('ready');
}
function restart(self: Deck) {
  reset(self);
  save();
}

// The stamp card and line position survive closing the game. Camera, finger
// contacts and any pending trick always start fresh at the new screen size.
function resume(self: Deck) {
  const s = self.state;
  if (!s.stamps || s.stamps.length !== 4 || typeof s.progress !== 'number' ||
      s.progress < 0 || s.progress > 4 || s.progress !== math.floor(s.progress)) return reset(self);
  s.score = s.challenge ? 4 : 0;
  if (!s.challenge) for (const stamped of s.stamps) if (stamped) s.score++;
  goals(self);
  prompt(s.challenge ? (s.progress === 4 ? 'done' : 'start_line') : s.score === 4 ? 'complete' : 'ready');
}

function launch(self: Deck, trick: number) {
  tracking = false;
  index = trick;
  const s = self.state;
  s.pinned = s.loaded = false;
  s.trick = tricks[index];
  s.air = true;
  pads(self);
  s.catchable = s.perfect = s.landed = false;
  time = landing = 0;
  caught = false;
  playSound('pop', { speed: 1 + index * .025 });
  prompt('air');
}
const duration = 1.55;
function tilt(self: Deck, angle: number) {
  landing = 0;
  lean = angle;
  go.set_rotation(vmath.quat_rotation_z(angle), self.go);
  go.set_position(self.base_pos.add(vmath.vector3(0, .245 * math.sin(angle), 0)), self.go);
}

// A tap has a different job while airborne, between rounds and at rest.
function tap(self: Deck): boolean {
  const s = self.state;
  if (s.air) {
    if (s.catchable) {
      s.catchable = false;
      caught = true;
      catchTime = time;
      s.perfect = math.abs(time / duration - .72) < .077;
      playSound('catch', { speed: s.perfect ? 1.19 : 1 });
      prompt(s.perfect ? 'perfect' : 'caught');
    }
    return true;
  }
  if (s.progress === 4) { restart(self); return true; }
  if (s.score !== 4 || s.challenge) return false;
  s.challenge = true;
  s.stamps = [false,false,false,false];
  save();
  goals(self);
  prompt('start_line');
  return true;
}

function release(self: Deck) {
  self.state.pinned = self.state.loaded = tracking = false;
  if (!self.state.air) tilt(self, 0);
}

function cancelGesture(self: Deck) {
  pointer.clear();
  if (tracking || self.state.pinned) {
    release(self);
    prompt('ready');
  }
}

function twoFingers(self: Deck, contacts: Contact[]) {
  const s = self.state;
  if (!s.pinned) {
    const a = contacts[0], b = contacts[1];
    if (a.released || b.released || (!a.pressed && !b.pressed)) return;
    const tail = a.x < b.x ? a : b, nose = a.x < b.x ? b : a;
    if (tail.x >= 640 || nose.x < 640 || nose.x - tail.x < 160) return;
    tracking = false;
    s.pinned = true;
    rear = tail.id;
    front = nose.id;
    tailX = tail.x;
    tailY = tail.y;
    noseY = nose.y;
    prompt('pin');
  }
  // Defold can reorder contacts when a finger is lifted. Follow IDs.
  let tail: Contact | undefined, nose: Contact | undefined;
  for (const p of contacts) {
    if (p.id === rear) tail = p;
    if (p.id === front) nose = p;
  }
  if (!tail || !nose || (tail.released && !nose.released) ||
      math.abs(tail.x - tailX) > 126 || math.abs(tail.y - tailY) > 112) {
    release(self);
    prompt('retry_pin');
    return;
  }
  const lift = math.max(0, nose.y - noseY);
  tilt(self, .07 + math.min(.24, lift * .001));
  if (s.loaded !== (lift > 90)) {
    s.loaded = lift > 90;
    prompt(s.loaded ? 'flick' : 'pin');
  }
  if (nose.released) {
    if (s.loaded) launch(self, 4);
    else { release(self); prompt('retry_pin'); }
  }
}

function handlePointers(self: Deck, contacts: Contact[]) {
  const s = self.state;
  if (s.pinned || (contacts.length >= 2 && !s.air && s.score < 4 && !s.challenge))
    return twoFingers(self, contacts);
  for (const action of contacts) {
    const x = action.x, y = action.y;
    if (action.pressed) {
      if (tap(self)) return;
      if (tracking) continue;
      landing = lean = 0;
      primary = action.id;
      startX = x;
      startY = y;
      tracking = true;
    }
    if (!tracking || action.id !== primary) continue;
    // Defold reports logical coordinates, even when the canvas is tall.
    const dx = x - startX, dy = (y - startY) * (16/9) / aspect;
    if (!action.released) {
      tilt(self, math.min(.24, math.sqrt(dx * dx + dy * dy) * .00072));
    } else if (dx * dx + dy * dy < 44 * 44) {
      release(self);
    } else {
      launch(self, math.abs(dx) > math.abs(dy) ? (dx < 0 ? 1 : 2) : dy > 0 ? 0 : 3);
    }
  }
}

export default defineScript<Deck['props'], Deck['state']>({
  persist: ['stamps','bonus','challenge','progress','breaks'],
  init(self) { method.reset(); reset(self); },
  onLoad: resume,
  onInput(self, key, action) {
    const s = self.state;
    if (key === hash('unplug')) return method.reset();
    method.push(action);
    if (key === hash('use') || key === hash('fingers')) return pointer.push(action);
    if (!action.pressed) return;
    if (key === hash('restart')) return restart(self);
    if (key === hash('catch')) { tap(self); return; }
    if (s.pinned || s.air || (s.score === 4 && !s.challenge) || s.progress === 4) return;
    for (let i = 0; i < (s.challenge ? 4 : tricks.length); i++) {
      if (key === hash(tricks[i])) { lean = .16; launch(self, i); return; }
    }
  },
  onInputFocus(self, active) { if (!active) cancelGesture(self); },
  onWindow(self, event) {
    if (event === window.WINDOW_EVENT_RESIZED) resized = true;
    if (event === window.WINDOW_EVENT_FOCUS_LOST || event === window.WINDOW_EVENT_ICONIFIED) cancelGesture(self);
  },
  update(self, dt) {
    if (resized) layout(self);
    if (aspect === 0) return;
    updatePrompts(self);
    const s = self.state;
    const input = pointer.read();
    if (input) handlePointers(self, input.contacts);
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
    const roll = index === 1 || index === 4 ? -turn : index === 2 ? turn : 0;
    const spin = index === 3 || index === 4 ? turn : 0;
    go.set_rotation(
      vmath.quat_rotation_y(spin).mul(vmath.quat_rotation_z(pitch)).mul(vmath.quat_rotation_x(roll)),
      self.go,
    );
    const height = (index === 4 ? 1.13 : 1.08) * t * (1 - t);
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
    if (index === 4) {
      if (caught && !s.bonus) { s.bonus = true; save(); }
      goals(self);
      prompt(caught ? 'tre_land' : 'miss');
      return;
    }
    if (s.challenge) {
      const correct = caught && index === self.props.line[s.progress];
      if (correct) {
        s.stamps[index] = true;
        s.progress++;
      } else {
        s.breaks++;
        s.progress = 0;
        s.stamps = [false,false,false,false];
      }
      save();
      goals(self);
      prompt(s.progress === 4 ? 'done' : correct ? 'land' : 'broken');
      return;
    }
    if (caught && !s.stamps[index]) {
      s.stamps[index] = true;
      s.score++;
      save();
      setEnabled(object('stamp' + index)!, true);
    }
    pads(self);
    prompt(s.score === 4 ? 'complete' : caught ? 'land' : 'miss');
  },
});
