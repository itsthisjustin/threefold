import { defineScript, meshes, object, Obj, playSound, setEnabled, setCamera } from 'threefold/runtime';
import { stickInput } from 'threefold/stdlib/stick';
import { setFrame, clipFrame, AtlasCell } from 'threefold/stdlib/atlas';
import {
  controls,
  method,
  selectDevice,
  interrupted,
  outcome,
  Round,
  pauseTap,
  pointer,
  progress,
} from './round';

import { attackTime, dashTime, foe, Foe, Spawn, Library, footPose, hitWindow, patrol } from './valeMotion';
type Ranger = Obj<
  Round & {
    unit: number;
    columns: number;
    rows: number;
    cell: AtlasCell;
    edge: number;
    far: number;
    floor: number;
    reach: number;
    spawns: Spawn[];
    boots: { columns: number; rows: number; cell: AtlasCell };
    clips: Library;
    effects: {
      columns: number;
      rows: number;
      cell: AtlasCell;
      clips: Library;
      ambient: { name: string; id: string; speed: number; phase: number; first: number }[];
    };
  },
  {
    x: number;
    feet: number;
    vy: number;
    grounded: boolean;
    airborne: boolean;
    leftWall: boolean;
    edge: boolean;
    crossed: boolean;
    active: boolean;
    dashReady: boolean;
    dashes: number;
    dashDirection: number;
    pose: number;
    foot: number;
    changes: number;
    move: string;
    clean: boolean;
    cutting: boolean;
    health: number;
    strike: number;
    attacks: number;
    blocks: number;
    defeated: number;
    cleared: number;
    collected: boolean;
    leftClear: boolean;
    unlocked: boolean;
    method: ReturnType<typeof method.read>;
    paused: boolean;
    done: boolean;
    won: boolean;
    fell: boolean;
  }
>;
const actors: Foe[] = [];
const surfaces: url[] = [],
  frames: number[] = [];
const enemy = (i: number) => object('enemy' + i)!;
const show = (id: string, on: boolean) => {
  const obj = object(id)!;
  if (!!obj.disabled === on) setEnabled(obj, on);
};
const clamp = (x: number, a: number, b: number) => math.min(b, math.max(a, x));
const stick = stickInput(hash('moveLeft'), hash('moveRight'));
let left = false,
  right = false,
  attacking = false;
let touchLeft = false,
  touchRight = false,
  touchStrike = false;
let elapsed = 0,
  facing = 1,
  velocity = 0,
  stride = 0,
  landing = 0;
let grace = 0,
  queued = 0,
  swing = 0,
  cooldown = 0,
  dash = 0,
  charge = 0,
  immune = 0;

const steps = () => object('footwork')!;
let bootSurface: url;
let bootFrame = -1;
let nextPuff = 0,
  lookX = 0,
  lookY = 0,
  lens = 1,
  shake = 0,
  freeze = 0,
  hurt = 0,
  chain = 0;
const puffs: { node: Obj; surface: url; name: string; age: number; duration: number; frame: number }[] = [];
const winds: { surface: url; frame: number }[] = [];

function change(self: Ranger, actor: number, tile: number) {
  if (frames[actor] === tile) return;
  const p = self.props;
  frames[actor] = tile;
  setFrame(surfaces[actor], p.columns, p.rows, tile, actor === 0 ? 0 : p.spawns[actor - 1].first, p.cell);
}

function initFX(self: Ranger) {
  const effects = self.props.effects;
  nextPuff = 0;
  for (let i = 0; i < 8; i++) {
    const node = object('puff' + i)!;
    puffs[i] = { node, surface: meshes(node)[0].url, name: 'hit', age: 0, duration: 0, frame: -1 };
    setEnabled(node, false);
  }
  for (let i = 0; i < effects.ambient.length; i++) {
    const src = effects.ambient[i],
      surface = meshes(object(src.id)!)[0].url;
    winds[i] = { surface, frame: -1 };
  }
}

function spray(self: Ranger, name: string, x: number, y: number, duration: number, dir = 1) {
  const p = puffs[nextPuff];
  nextPuff = (nextPuff + 1) % 8;
  p.name = name;
  p.age = 0;
  p.duration = duration;
  setEnabled(p.node, true);
  go.set_rotation(vmath.quat_rotation_y(dir < 0 ? math.pi : 0), p.node.go);
  place(self, p.node, x, y);
}

function animateEffects(self: Ranger, dt: number) {
  const p = self.props.effects;
  for (let i = 0; i < p.ambient.length; i++) {
    const a = p.ambient[i],
      v = winds[i];
    const frame = clipFrame(p.clips[a.name], elapsed * a.speed + a.phase, true);
    if (v.frame !== frame) {
      v.frame = frame;
      setFrame(v.surface, p.columns, p.rows, frame, a.first, p.cell);
    }
  }
  for (const v of puffs) {
    if (v.duration === 0) continue;
    const frame = clipFrame(p.clips[v.name], v.age / v.duration);
    if (frame !== v.frame) {
      v.frame = frame;
      setFrame(v.surface, p.columns, p.rows, frame, p.clips.hit.first, p.cell);
    }
    v.age += dt;
    if (v.age >= v.duration) {
      setEnabled(v.node, false);
      v.duration = 0;
    }
  }
}

// The HUD uses the independent viewmodel camera. The castle, cable,
// arch and sparks move by different amounts as the lens tracks the fight.
function camera(self: Ranger, dt: number) {
  const s = self.state,
    unit = self.props.unit;
  const active = s.active;
  lens += ((active ? 0.71 : 1) - lens) * (1 - math.exp(-3.6 * dt));
  const room = (1 - lens) * 316;
  const ahead = facing * 15 + velocity * 0.2;
  const center = clamp(s.x - 320 + ahead, -room, room);
  const height = clamp((244 - s.feet) * 0.38 - 9, -room * 0.44, room * 0.44);
  lookX += (center - lookX) * (1 - math.exp(-6.3 * dt));
  lookY += (height - lookY) * (1 - math.exp(-6.6 * dt));
  const x = (lookX + shake * math.sin(123 * elapsed)) * unit;
  const y = (lookY + shake * 0.72 * math.cos(85 * elapsed)) * unit;
  setCamera({
    eye: vmath.vector3(x, y, 12),
    target: vmath.vector3(x, y, 0),
    fov: 2 * math.atan(math.tan((19 * math.pi) / 180) * lens),
    viewmodel: !s.clean || s.paused || s.done,
  });
  shake = math.max(0, shake - 25 * dt);
}

function drawRanger(self: Ranger) {
  const s = self.state,
    p = self.props;
  const floor = s.x <= p.edge ? 256 : s.x >= p.far ? p.floor : 500;
  show('footShadow', floor < 500);
  if (floor < 500) {
    const shadow = object('footShadow')!;
    place(self, shadow, s.x, floor + 1);
    go.set_scale(clamp(1 - (floor - s.feet) * 0.006, 0.3, 1), shadow.go);
  }
  const foot = footPose(
    p.clips,
    elapsed,
    s.grounded,
    s.x <= 28 || s.x >= 610 ? 0 : velocity,
    s.vy,
    stride,
    landing,
    dash
  );
  const tile =
    dash > 0
      ? foot
      : s.strike > 0
        ? clipFrame(p.clips[s.move], 1 - s.strike / attackTime)
        : hurt > 0
          ? clipFrame(p.clips.hurt, 1 - hurt / 0.22)
          : foot;
  if (tile !== s.pose) s.changes++;
  s.pose = tile;
  s.foot = foot;
  change(self, 0, tile);
  const boots = steps();
  if (foot !== bootFrame) {
    bootFrame = foot;
    setFrame(bootSurface, p.boots.columns, p.boots.rows, foot, 0, p.boots.cell);
  }
  // Match the two pieces at the belt. The boots keep the same world
  // contact points when the torso leans into a blow.
  const angle = vmath.quat_rotation_y(facing < 0 ? math.pi : 0);
  go.set_rotation(angle, self.go);
  go.set_rotation(angle, boots.go);
  place(self, self, s.x, s.feet - 19);
  place(self, boots, s.x, s.feet - 19);
  const glow = dash > 0 ? 1.9 : immune > 0 ? 1 + 0.44 * math.sin(immune * 27) : 1;
  const colour = vmath.vector4(glow, glow, glow, 0);
  go.set(surfaces[0], 'emissive', colour);
  go.set(bootSurface, 'emissive', colour);
}

function place(self: Ranger, actor: Obj, x: number, y: number) {
  go.set_position(
    vmath.vector3((x - 320) * self.props.unit, (180 - y) * self.props.unit, actor.base_pos.z),
    actor.go
  );
}

function clearControls() {
  stick.clear();
  left = right = attacking = touchLeft = touchRight = touchStrike = false;
  queued = swing = 0;
  pointer.clear();
}

function reset(self: Ranger) {
  clearControls();
  self.state.paused = false;
  facing = 1;
  elapsed =
    velocity =
    stride =
    landing =
    queued =
    cooldown =
    swing =
    dash =
    charge =
    immune =
    chain =
    shake =
    hurt =
    freeze =
    lookX =
    lookY =
      0;
  lens = 1;
  grace = 0.105;
  const s = self.state;
  s.x = 260;
  s.pose = s.foot = s.changes = 0;
  s.clean = s.cutting = false;
  s.move = '';
  s.feet = 256;
  s.health = 3;
  s.vy = s.defeated = s.cleared = s.strike = s.blocks = s.dashes = s.dashDirection = s.attacks = 0;
  s.active = s.done = s.won = s.fell = s.unlocked = s.leftClear = s.airborne = s.collected = false;
  s.crossed = s.leftWall = s.edge = false;
  s.grounded = s.dashReady = true;
  const count = self.props.spawns.length;
  for (let i = 0; i <= count; i++) {
    const node = i === 0 ? self : enemy(i - 1);
    surfaces[i] = meshes(node)[0].url;
    frames[i] = -1;
    change(self, i, i === 0 ? 0 : self.props.spawns[i - 1].first);
    go.set_position(node.base_pos, node.go);
    go.set_rotation(node.base_rot, node.go);
    go.set_scale(1, node.go);
    setEnabled(node, true);
    if (i > 0) {
      const spawn = self.props.spawns[i - 1];
      actors[i - 1] = foe(spawn);
      if (spawn.kind !== 'bat') {
        show('shade' + (i - 1), true);
        place(self, object('shade' + (i - 1))!, spawn.x, (spawn.left ? 256 : self.props.floor) + 1);
      }
    }
  }
  for (const id of ['cross', 'returnHint', 'finish', 'sealGate', 'heartGem']) show(id, false);
  for (const id of ['ready', 'life0', 'life1', 'life2']) show(id, true);
  go.set(surfaces[0], 'emissive', vmath.vector4(1, 1, 1, 0));
  initFX(self);
  bootSurface = meshes(steps())[0].url;
  bootFrame = -1;
  drawRanger(self);
  camera(self, 0);
  progress(0, count);
  outcome('start', self.props);
}

function movement(self: Ranger, dt: number, axis: number) {
  const s = self.state,
    p = self.props;
  const dx = axis || (right || touchRight ? 1 : 0) - (left || touchLeft ? 1 : 0);
  if (dx !== 0 && (dash <= 0 || dash === dashTime)) facing = dx > 0 ? 1 : -1;
  if (dash === dashTime) {
    s.dashDirection = facing;
    spray(self, 'slip', s.x, s.feet - 16, 0.205, facing);
    spray(self, 'gust', s.x, s.feet, 0.23, facing);
  }
  if (queued > 0 && grace > 0) {
    s.vy = -312;
    s.grounded = false;
    queued = grace = landing = 0;
    spray(self, 'step', s.x, s.feet, 0.23);
    playSound('leap');
  }
  queued = math.max(0, queued - dt);
  dash = math.max(0, dash - dt);
  charge = math.max(0, charge - dt);
  if (charge === 0 && !s.dashReady) {
    s.dashReady = true;
    show('ready', true);
  }
  velocity += (dx * 154 - velocity) * (1 - math.exp(-24 * dt));
  const prev = s.feet,
    origin = s.x;
  s.x = clamp(s.x + (dash > 0 ? 428 * facing : velocity) * dt, 28, 610);
  s.feet += (s.vy + 280 * dt) * dt;
  s.vy += 560 * dt;
  const floor = s.x <= p.edge ? 256 : s.x >= p.far ? p.floor : 500;
  landing = math.max(0, landing - dt);
  if (prev <= floor && s.feet >= floor) {
    if (!s.grounded) {
      landing = 0.15;
      spray(self, 'step', s.x, floor, 0.19);
    }
    s.grounded = true;
    grace = 0.105;
    s.feet = floor;
    s.vy = 0;
  } else {
    s.grounded = false;
    grace = math.max(0, grace - dt);
  }
  s.leftWall = s.x <= 34;
  s.edge = s.x >= p.edge - 31 && s.x <= p.edge;
  s.crossed = s.x >= p.far;
  s.airborne = s.feet < 207;
  cooldown -= dt;
  s.strike = math.max(0, s.strike - dt);
  chain = math.max(0, chain - dt);
  if ((attacking || touchStrike || swing > 0) && cooldown <= 0) {
    swing = 0;
    s.strike = attackTime;
    cooldown = attackTime;
    s.move = chain === 0 || s.move === 'thrust' ? 'cut' : s.move === 'cut' ? 'lift' : 'thrust';
    chain = 0.62;
    s.attacks++;
    playSound('blade', { speed: s.move === 'thrust' ? 1.24 : s.move === 'lift' ? 1.08 : 0.93 });
  }
  swing = math.max(0, swing - dt);
  if (s.grounded && dash === 0) {
    const prevStep = math.floor(stride * 2);
    stride += math.abs(s.x - origin) / 44;
    if (math.floor(stride * 2) !== prevStep) spray(self, 'step', s.x - 7 * facing, s.feet, 0.15);
  }
  immune = math.max(0, immune - dt);
  hurt = math.max(0, hurt - dt);
  s.cutting = s.strike > 0 && hitWindow(s.move, 1 - s.strike / attackTime) && dash <= 0;
}

function encounter(self: Ranger, dt: number) {
  const s = self.state,
    p = self.props;
  let leftAlive = false;
  for (let i = 0; i < p.spawns.length; i++) {
    const spawn = p.spawns[i],
      a = actors[i],
      node = enemy(i);
    const bat = spawn.kind === 'bat',
      guard = spawn.kind === 'guard';
    if (a.hit >= 0) {
      if (a.hit >= 1) continue;
      a.hit = math.min(1, a.hit + dt / 0.33);
      const t = a.hit;
      change(self, i + 1, clipFrame(bat ? p.clips.batHit : guard ? p.clips.guardHit : p.clips.houndHit, t));
      place(self, node, a.x + 23 * a.knock * t, a.y - 46 * t + 38 * t * t);
      if (t === 1) {
        setEnabled(node, false);
        s.cleared++;
        spray(self, 'burst', a.x + 21 * a.knock, a.y - 8, 0.32);
      }
      continue;
    }
    if (spawn.left) leftAlive = true;
    const near = spawn.left ? s.x <= p.edge + 14 : s.x >= p.far - 14;
    const wasIdle = a.charge < 0;
    patrol(
      a,
      spawn,
      p.clips,
      elapsed,
      dt,
      near,
      s.x,
      spawn.left ? 256 : p.floor,
      spawn.left ? 30 : p.far + 11,
      spawn.left ? p.edge - 11 : 603
    );
    if (!guard && !bat && wasIdle && a.charge >= 0) spray(self, 'step', a.x, a.y + 8, 0.21);
    change(self, i + 1, a.pose);
    go.set_rotation(vmath.quat_rotation_y(a.turn > 0 ? math.pi : 0), node.go);
    place(self, node, a.x, a.y);
    if (!bat) place(self, object('shade' + i)!, a.x, (spawn.left ? 256 : p.floor) + 1);
    const x = a.x - s.x,
      y = math.abs(a.y - (s.feet - 19));
    const reach = p.reach + (s.move === 'thrust' ? 7 : 0);
    const threatening = guard ? -x * a.turn >= -12 && -x * a.turn < 53 : math.abs(x) < 19;
    if (
      s.cutting &&
      a.swing !== s.attacks &&
      x * facing >= -19 &&
      x * facing < reach &&
      y < (bat ? 54 : 41)
    ) {
      a.swing = s.attacks;
      a.knock = facing;
      a.health--;
      spray(self, 'hit', a.x, a.y, 0.17);
      freeze = 0.033;
      shake = math.max(shake, a.health > 0 ? 1 : 1.65);
      if (a.health > 0) {
        a.stun = 0.31;
        a.charge = -1;
        a.rest = 0.43;
        s.blocks++;
        playSound('parry');
      } else {
        a.hit = 0;
        if (!bat) show('shade' + i, false);
        s.defeated++;
        progress(s.defeated, p.spawns.length);
      }
    } else if (a.dangerous && threatening && y < 22 && immune <= 0) {
      s.health--;
      show('life' + s.health, false);
      immune = 1.15;
      hurt = 0.22;
      shake = 2.15;
      freeze = 0.045;
      spray(self, 'hit', s.x, s.feet - 18, 0.21);
      playSound('parry', { speed: 0.72 });
      if (s.health === 0) break;
    }
  }
  s.leftClear = !leftAlive;
  if (s.leftClear && !s.collected) {
    const heart = object('heartGem')!;
    if (math.abs(s.x - 241) < 18 && math.abs(s.feet - 256) < 32) {
      s.collected = true;
      if (s.health < 3) {
        show('life' + s.health, true);
        s.health++;
      }
      show('heartGem', false);
      playSound('seal', { speed: 1.45, volume: 0.32 });
    } else {
      show('heartGem', true);
      place(self, heart, 241, 226 + 3 * math.sin(elapsed * 5));
    }
  }
  if (!s.unlocked && s.cleared === p.spawns.length) {
    s.unlocked = true;
    show('sealGate', true);
    playSound('seal');
  }
  if (s.unlocked) place(self, object('sealGate')!, 600, p.floor - 31 + 4 * math.sin(elapsed * 4));
  show('finish', s.unlocked);
  show('cross', s.leftClear && s.x < p.edge && !s.unlocked);
  show('returnHint', !s.leftClear && s.crossed);
}

function startDash(self: Ranger) {
  const s = self.state;
  if (!s.dashReady) return;
  dash = dashTime;
  charge = 0.94;
  immune = math.max(immune, 0.29);
  s.dashes++;
  s.dashReady = false;
  show('ready', false);
  playSound('blade', { speed: 1.43 });
}

function pause(self: Ranger, paused: boolean) {
  clearControls();
  self.state.paused = paused;
  camera(self, 0);
  outcome(paused ? 'paused' : 'playing', self.props);
}

function pointers(self: Ranger) {
  const input = pointer.read();
  if (!input) return;
  const s = self.state;
  if (s.done) {
    for (const p of input.contacts) if (p.pressed) return reset(self);
    return;
  }
  if (pauseTap(self.props.pad, input.contacts, s.paused)) return pause(self, !s.paused);
  if (s.paused) return;
  if (!input.touch) {
    const p = input.contacts[0];
    touchStrike = !p.released;
    if (p.pressed) {
      s.active = true;
      swing = 0.15;
    }
    return;
  }
  const { held, pressed } = controls(self.props.pad, input.contacts);
  touchLeft = held.left === true;
  touchRight = held.right === true;
  touchStrike = held.strike === true;
  if (touchLeft || touchRight || touchStrike || pressed.jump || pressed.dash) s.active = true;
  if (pressed.jump) queued = 0.14;
  if (pressed.strike) swing = 0.15;
  if (pressed.dash) startDash(self);
}

export default defineScript<Ranger['props'], Ranger['state']>({
  init(self) {
    method.reset();
    reset(self);
  },
  onInput(self, key, action) {
    const s = self.state;
    if (key === hash('unplug')) method.reset();
    else method.push(action);
    if (key === hash('restart') && action.pressed) return reset(self);
    if (key === hash('fingers') || key === hash('tap')) return pointer.push(action);
    if (s.done) return;
    if (key === hash('unplug')) return s.active ? pause(self, true) : clearControls();
    if (key === hash('pause') && action.pressed) return pause(self, !s.paused);
    if (s.paused) return;
    if (key === hash('clean') && action.pressed) {
      s.clean = !s.clean;
      camera(self, 0);
      return;
    }
    if (stick.push(key, action.value)) return;
    if (key === hash('left')) left = !action.released;
    if (key === hash('right')) right = !action.released;
    if (key === hash('attack')) attacking = !action.released;
    if (!action.pressed) return;
    s.active = true;
    if (key === hash('jump')) queued = 0.14;
    if (key === hash('attack')) swing = 0.15;
    if (key === hash('dash')) startDash(self);
  },
  onInputFocus(_self, active) {
    if (!active) clearControls();
  },
  onWindow(self, event) {
    if (!interrupted(event)) return;
    if (self.state.active && !self.state.done) pause(self, true);
    else clearControls();
  },
  update(self, dt) {
    const s = self.state;
    s.method = selectDevice(self.props.pad, !s.paused && !s.done);
    pointers(self);
    const axis = stick.read().x;
    if (s.paused || s.done) return;
    if (axis !== 0) s.active = true;
    elapsed += dt;
    if (!s.active) {
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i],
          spawn = self.props.spawns[i];
        const bat = spawn.kind === 'bat';
        const t = elapsed + spawn.phase;
        const move = bat ? 'flap' : spawn.kind === 'guard' ? 'brace' : 'crouch';
        a.y = spawn.y + (bat ? 5 * math.sin(t * 4) : 0);
        change(self, i + 1, clipFrame(self.props.clips[move], t * (bat ? 1.8 : 1), true));
        place(self, enemy(i), a.x, a.y);
      }
    } else {
      const step = math.max(0, dt - freeze);
      freeze = math.max(0, freeze - dt);
      if (step > 0) {
        movement(self, step, axis);
        encounter(self, step);
      }
    }
    drawRanger(self);
    animateEffects(self, dt);
    camera(self, dt);
    s.fell = s.feet > 360;
    s.won = s.unlocked && s.grounded && s.x > 583;
    if (s.fell || s.health === 0 || s.won) {
      s.done = true;
      camera(self, 0);
      for (const id of ['returnHint', 'cross', 'finish']) show(id, false);
      outcome(s.won ? 'won' : 'lost', self.props);
    }
  },
});
