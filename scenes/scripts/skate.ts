import { defineScript, Obj, emit, save, pauseSound, playSound, setSoundVolume } from 'threefold/runtime';
import { pointerInput, Contact } from 'threefold/stdlib/pointer';
import { inputMethod } from 'threefold/stdlib/input';
import { stickInput } from 'threefold/stdlib/stick';
import { Park, rider, advance, start, names, pop } from './skateMotion';
import { Stats, Panel, inside, placePanels, initPanels, hud } from './skateHud';
import { follow, pose } from './skateView';

type Deck = Obj<{ park: Park; labels: Panel[]; line: number[] }, Stats>;
const pointer = pointerInput();
const method = inputMethod();
const stick = stickInput(hash('steerLeft'), hash('steerRight'), hash('slow'), hash('fast'));
const pad = { left: false, right: false, grind: false, manual: false };
let left = false,
  right = false,
  forward = false,
  brake = false,
  grind = false,
  manual = false;
let tracking = false,
  airborneFinger = false,
  finger = 0,
  startX = 0,
  startY = 0,
  rear = 0,
  front = 0,
  nose = 0,
  pulled = false;
let aspect = 0,
  resize = true;
let rollGain = 0,
  railGain = 0;

function pauseLoops(paused: boolean) {
  for (const track of ['rolling', 'grinding', 'rooftop']) pauseSound(track, paused);
}
function rideSound(s: Stats, dt: number) {
  const rolling = s.active && !s.done && s.bail === 0 && !s.air && !s.grinding;
  const roll = rolling ? s.speed * 0.032 : 0,
    rail = s.grinding && !s.done ? 0.46 : 0;
  const fade = math.min(1, dt * 22);
  if (roll !== rollGain) {
    rollGain = math.abs(roll - rollGain) < 0.001 ? roll : rollGain + (roll - rollGain) * fade;
    setSoundVolume('rolling', rollGain);
  }
  if (rail !== railGain) {
    railGain = math.abs(rail - railGain) < 0.001 ? rail : railGain + (rail - railGain) * fade;
    setSoundVolume('grinding', railGain);
  }
}

function release(s: Stats) {
  tracking = pulled = s.pinned = false;
  pad.left = pad.right = pad.grind = pad.manual = false;
  pointer.clear();
}
function stopInput(s: Stats) {
  release(s);
  left = right = forward = brake = grind = manual = false;
  stick.clear();
}
function layout(self: Deck) {
  const [w, h] = window.get_size();
  resize = w <= 0 || h <= 0;
  if (resize || w / h === aspect) return;
  release(self.state);
  aspect = w / h;
  self.state.portrait = aspect < 1;
  self.state.method = method.read(aspect < 1 ? 'touch' : undefined);
  placePanels(self.props.labels, aspect, self.state.method === 'touch');
}

function reset(self: Deck, initial = false) {
  const best = initial ? 0 : self.state.best;
  self.state = {
    ...rider(self.props.park),
    best,
    method: 'keys',
    paused: false,
    portrait: false,
    clean: false,
    stamps: [false, false, false, false],
    score: 0,
    bonus: false,
    progress: 0,
    breaks: 0,
    challenge: false,
    pinned: false,
  };
  stopInput(self.state);
  aspect = 0;
  layout(self);
  pose(self.go, self.state, self.props.park);
  follow(self.state, self.props.park, aspect, 0);
  hud(self.state, self.props.line, pad);
  rideSound(self.state, 1);
  if (!initial) {
    pauseLoops(false);
    save();
  }
}

function resume(self: Deck) {
  const s = self.state;
  if (typeof s.best !== 'number' || s.best < 0 || s.best > 9999999 || s.best !== math.floor(s.best))
    s.best = 0;
  if (
    !s.stamps ||
    s.stamps.length !== 4 ||
    typeof s.progress !== 'number' ||
    s.progress < 0 ||
    s.progress > 4 ||
    s.progress !== math.floor(s.progress)
  ) {
    s.stamps = [false, false, false, false];
    s.progress = 0;
  }
  s.score = 0;
  for (let i = 0; i < 4; i++) {
    s.stamps[i] = s.stamps[i] === true;
    if (s.stamps[i]) s.score++;
  }
  s.bonus = s.bonus === true;
  s.challenge = s.challenge === true && s.score === 4;
  if (!s.challenge) s.progress = 0;
}

function pause(s: Stats, on: boolean) {
  if (s.done) return;
  s.paused = on;
  stopInput(s);
  pauseLoops(on);
}
function line(s: Stats) {
  if (s.score === 4 && !s.air && !s.done && !s.paused && (!s.challenge || s.progress === 4)) {
    s.challenge = true;
    s.progress = 0;
    save();
  }
}
function trick(self: Deck, index: number) {
  const s = self.state;
  if (s.paused || s.done) return;
  const perfect = s.perfect;
  if (pop(self.props.park, s, index)) playSound('pop', { speed: 1 + index * 0.025 });
  else if (!perfect && s.perfect) playSound('catch', { speed: 1.14 });
}
function landed(self: Deck, completed: boolean) {
  const s = self.state;
  playSound('wheels', { speed: s.perfect ? 1.08 : 1 });
  if (!completed) return;
  const i = names.indexOf(s.lastTrick);
  if (i < 0) return;
  if (i === 4 && !s.bonus) {
    s.bonus = true;
    save();
  }
  if (i < 4 && !s.stamps[i]) {
    s.stamps[i] = true;
    s.score++;
    save();
  } else if (s.challenge && s.progress < 4) {
    if (i === self.props.line[s.progress]) s.progress++;
    else {
      s.progress = 0;
      s.breaks++;
    }
    save();
  }
}

// The lower corners steer and balance. The open middle still accepts a
// one-finger flick or a two-finger tail hold and nose flick for a 360 flip.
function gestures(self: Deck, points: Contact[]) {
  const s = self.state;
  const free: Contact[] = [];
  pad.left = pad.right = pad.grind = pad.manual = false;
  for (const p of points) {
    if (p.pressed && s.done) {
      reset(self);
      return;
    }
    if (p.pressed && (inside('pause', p.x, p.y) || (s.paused && inside('overlay', p.x, p.y)))) {
      pause(s, !s.paused);
      return;
    }
    if (p.pressed && s.score === 4 && inside('goal', p.x, p.y)) {
      line(s);
      return;
    }
    if (s.paused || s.done) continue;
    if (s.method === 'touch' && inside('turnL', p.x, p.y)) pad.left = !p.released;
    else if (s.method === 'touch' && inside('turnR', p.x, p.y)) pad.right = !p.released;
    else if (s.method === 'touch' && inside('railBtn', p.x, p.y)) pad.grind = !p.released;
    else if (s.method === 'touch' && inside('manualBtn', p.x, p.y)) pad.manual = !p.released;
    else free.push(p);
  }
  if (s.pinned || free.length >= 2) {
    if (!s.pinned) {
      const a = free[0],
        b = free[1];
      const tail = a.x < b.x ? a : b,
        t = a.x < b.x ? b : a;
      if (tail.x >= 640 || t.x < 640 || tail.released || t.released || (!tail.pressed && !t.pressed)) return;
      tracking = pulled = false;
      s.pinned = true;
      rear = tail.id;
      front = t.id;
      startX = tail.x;
      startY = tail.y;
      nose = t.y;
    }
    let tail: Contact | undefined, t: Contact | undefined;
    for (const p of free) {
      if (p.id === rear) tail = p;
      if (p.id === front) t = p;
    }
    if (!tail || !t || math.abs(tail.x - startX) > 132 || math.abs(tail.y - startY) > 112) {
      s.pinned = false;
      return;
    }
    const flick = t.y - nose > 84;
    if (tail.released || t.released) {
      // Browsers can deliver two lifts a frame apart. If the tail goes
      // first, the nose must already have crossed the line while pinned.
      s.pinned = false;
      if (flick && (t.released || pulled)) trick(self, 4);
    } else pulled = flick;
    return;
  }
  for (const p of free) {
    if (p.pressed) {
      tracking = true;
      airborneFinger = s.air;
      finger = p.id;
      startX = p.x;
      startY = p.y;
      // Catch on contact. A thumb can stay down past the landing, especially
      // on a slower display. Releasing it must not pop the board a second time.
      if (s.catchable) trick(self, 0);
    }
    if (tracking && p.id === finger && p.released) {
      tracking = false;
      if (airborneFinger && !s.air) continue;
      const dx = p.x - startX,
        dy = ((p.y - startY) * 1280) / (720 * aspect);
      if (math.max(math.abs(dx), math.abs(dy)) < 65) trick(self, 0);
      else trick(self, math.abs(dx) > math.abs(dy) ? (dx < 0 ? 1 : 2) : dy > 0 ? 0 : 3);
    }
  }
}

export default defineScript<Deck['props'], Stats>({
  persist: ['best', 'stamps', 'bonus', 'progress', 'challenge'],
  init(self) {
    method.reset();
    initPanels(self.props.labels);
    reset(self, true);
  },
  onLoad: resume,
  onInput(self, key, action) {
    const s = self.state;
    if (key === hash('unplug')) {
      method.reset();
      if (s.active) pause(s, true);
      else stopInput(s);
      return;
    }
    method.push(action);
    if (action.touch) s.clean = false;
    if (key === hash('restart') && action.pressed) return reset(self);
    if (key === hash('fingers') || key === hash('use')) return pointer.push(action);
    if (key === hash('pause') && action.pressed) return pause(s, !s.paused);
    if (s.done || s.paused) return;
    if (key === hash('clean') && action.pressed) {
      s.clean = !s.clean;
      return;
    }
    if (stick.push(key, action.value)) return;
    if (key === hash('left')) left = !action.released;
    if (key === hash('right')) right = !action.released;
    if (key === hash('push')) forward = !action.released;
    if (key === hash('brake')) brake = !action.released;
    if (key === hash('grind')) grind = !action.released;
    if (key === hash('manual')) manual = !action.released;
    if (!action.pressed) return;
    if (key === hash('line')) return line(s);
    for (let i = 0; i < names.length; i++) if (key === hash(names[i])) return trick(self, i);
  },
  onInputFocus(self, active) {
    if (!active) stopInput(self.state);
  },
  onWindow(self, event) {
    if (event === window.WINDOW_EVENT_RESIZED) resize = true;
    if (event === window.WINDOW_EVENT_FOCUS_LOST || event === window.WINDOW_EVENT_ICONIFIED) {
      if (self.state.active) pause(self.state, true);
      else stopInput(self.state);
    }
  },
  update(self, dt) {
    if (resize) layout(self);
    if (aspect === 0) return;
    const next = method.read(self.state.portrait ? 'touch' : undefined);
    if (next !== self.state.method) {
      self.state.method = next;
      placePanels(self.props.labels, aspect, next === 'touch');
    }
    const fingers = pointer.read();
    if (fingers) gestures(self, fingers.contacts);
    const s = self.state,
      park = self.props.park,
      axis = stick.read(0.14);
    if (!s.paused && !s.done) {
      const input = {
        turn: axis.x !== 0 ? axis.x : (right || pad.right ? 1 : 0) - (left || pad.left ? 1 : 0),
        push: axis.y !== 0 ? axis.y : (forward ? 1 : 0) - (brake || (pad.left && pad.right) ? 1 : 0),
        grind: grind || pad.grind,
        manual: manual || pad.manual,
      };
      if (input.turn !== 0 || input.push > 0 || input.grind || input.manual) start(s);
      const lands = s.lands,
        completed = s.trickLands,
        bails = s.bails,
        rails = s.grinds,
        points = s.points,
        air = s.air;
      // Bound each contact test even when a browser frame is slow.
      const count = math.max(1, math.ceil(dt * 90));
      for (let i = 0; i < count && dt > 0; i++) advance(park, s, input, dt / count);
      if (s.lands > lands) landed(self, s.trickLands > completed);
      if (s.bails > bails) {
        playSound('bail');
        if (s.challenge && s.progress < 4) {
          s.progress = 0;
          s.breaks++;
          save();
        }
        emit(self, 'bail');
      }
      if (s.grinds > rails) {
        playSound('catch', { speed: 0.78 });
        emit(self, 'grind');
      }
      if (s.points > points) {
        if (s.points > s.best) {
          s.best = s.points;
          save();
        }
        emit(self, 'banked', { points: s.last });
      }
      if (!air && s.air && s.index < 0) playSound('pop', { speed: 0.87, volume: 0.53 });
      pose(self.go, s, park);
    }
    follow(s, park, aspect, s.paused || s.done ? 0 : dt);
    if (!s.paused) rideSound(s, dt);
    hud(s, self.props.line, pad);
  },
});
