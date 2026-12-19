import { defineScript, object, Obj, setEnabled, setLight, playSound } from 'threefold/runtime';
import { boxDetour, separateCircle, segmentBox, GroundBox } from 'threefold/stdlib/clearance';
import { Lens, pickingFrame, projectPoint, PickingFrame } from 'threefold/stdlib/picking';
import { stickInput } from 'threefold/stdlib/stick';
import { controls, method, selectDevice, interrupted, outcome, Round, pauseTap, pointer, progress } from './round';

type Survivor = Obj<Round & {
  count: number; cache: { x: number; z: number }; cover: GroundBox[]; second: { x: number; z: number }[]; camera: Lens;
}, {
  steering: boolean; active: boolean; method:ReturnType<typeof method.read>; paused: boolean; done: boolean; won: boolean; kills: number; grounded: number;
  wave: number; waveKills: number; health: number; ammo: number; shots: number;
  reloading: boolean; reloads: number; dodges: number; lastTarget: number;
  incoming: boolean; supplied: boolean; inCover: boolean; flanked: boolean;
}>;
const zombie = (i: number) => object('zombie' + i)!;
const joint = (id: string, part: string) => object(id + part)!.go;
const show = (id: string, enabled: boolean) => setEnabled(object(id)!, enabled);
const fallen: number[] = [];
const duration = .62, impact = .76, clip = 6;
let left = false, right = false, forward = false, back = false, trigger = false;
let vx = 0, vz = 0, elapsed = 0, flash = 0, stride = 0, cooldown = 0;
let refill = 0, respite = 0, invulnerable = 0, dodge = 0, recover = 0;
let frame: PickingFrame;
let autoWalk = false;
let stickX = 0, stickY = 0, touchFire = false, dodgePressed = false;
const walk = stickInput(hash('walkLeft'),hash('walkRight'),hash('walkBack'),hash('walkForward'));
const aim = stickInput(hash('aimLeft'),hash('aimRight'),hash('aimDown'),hash('aimUp'));

function beacon(on: boolean) {
  show('supply', on);
  show('resupply', on);
  setLight('beacon', on ? 4 : 0);
}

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

function supplies(self: Survivor) {
  for (let i = 0; i < clip; i++) show('round' + i, i < self.state.ammo);
  for (let i = 0; i < 3; i++) show('heart' + i, i < self.state.health);
  show('loading', self.state.reloading);
}

function startWave(self: Survivor, wave: number) {
  const s = self.state;
  s.wave = wave;
  s.waveKills = 0;
  s.incoming = false;
  show('first', wave === 1);
  show('second', wave === 2);
  show('incoming', false);
  progress(0, self.props.count);
  const player = go.get_position(self.go);
  for (let i = 0; i < self.props.count; i++) {
    const actor = zombie(i);
    fallen[i] = -1;
    const point = self.props.second[i];
    const p = wave === 1 ? actor.base_pos : vmath.vector3(point.x, math.abs(point.z) > 4.15 ? .18 : 0, point.z);
    go.set_position(p, actor.go);
    go.set_rotation(vmath.quat_rotation_y(math.atan2(player.x - p.x, player.z - p.z)), actor.go);
    pose('zombie' + i, 0, 0, 0, 0);
  }
  if (wave === 2) {
    invulnerable = .9;
    playSound('growl', { speed: .85 });
  }
}

function clearControls(self: Survivor) {
  left = right = forward = back = trigger = touchFire = autoWalk = false;
  stickX = stickY = 0;
  dodgePressed = false;
  walk.clear();
  aim.clear();
  self.state.steering = false;
  pointer.clear();
}

function reset(self: Survivor) {
  clearControls(self);
  self.state.paused = false;
  vx = vz = elapsed = flash = stride = cooldown = 0;
  refill = respite = invulnerable = dodge = recover = 0;
  const s = self.state;
  frame = pickingFrame(self.props.camera, 16 / 9);
  s.active = s.done = s.won = s.reloading = s.supplied = s.inCover = s.flanked = autoWalk = false;
  beacon(false);
  s.shots = s.kills = s.grounded = s.reloads = s.dodges = 0;
  s.health = 3;
  s.lastTarget = -1;
  s.ammo = clip;
  go.set_position(self.base_pos, self.go);
  go.set_rotation(self.base_rot, self.go);
  pose('survivor', 0, 0, 0, 0);
  startWave(self, 1);
  muzzle(false);
  show('hit', false);
  show('dash', false);
  supplies(self);
  outcome('start',self.props);
}

function reload(self: Survivor) {
  const s = self.state;
  if (s.reloading || s.ammo === clip) return;
  s.reloading = true;
  s.reloads++;
  refill = 1.04;
  playSound('reload');
  supplies(self);
}

// Pointer shots choose the nearest projected torso in a narrow cone. The
// assisted trigger chooses the nearest visible threat in world metres.
// The right stick fires along the same screen direction the player sees.
function shoot(self: Survivor, u?: number, v?: number, direction?: {x:number; y:number}) {
  const s = self.state;
  if (cooldown > 0 || s.done || s.reloading || s.incoming || s.waveKills === self.props.count) return;
  if (s.ammo === 0) return reload(self);
  const pos = go.get_position(self.go);
  const origin = direction && projectPoint(frame,{x:pos.x,y:pos.y+1.17,z:pos.z});
  const strength = direction ? math.sqrt(direction.x*direction.x + direction.y*direction.y) : 0;
  let best = u === undefined ? 1000 : 56*56, target = -1;
  for (let i = 0; i < self.props.count; i++) {
    if (fallen[i] >= 0) continue;
    const p = go.get_position(zombie(i).go);
    let cost = vmath.length(p.sub(pos));
    if (direction && origin) {
      const hit = projectPoint(frame, { x:p.x, y:p.y+1.17, z:p.z });
      if (!hit) continue;
      const x = (hit.u - origin.u)*1280, y = (hit.v - origin.v)*720;
      const dot = (direction.x*x + direction.y*y) / math.max(.001,strength*math.sqrt(x*x+y*y));
      if (dot < .91) continue;
      cost = (1 - dot)*1000 + cost*.01;
    } else if (u !== undefined && v !== undefined) {
      const hit = projectPoint(frame, { x: p.x, y: p.y + 1.17, z: p.z });
      if (!hit) continue;
      const dx = (hit.u - u) * 1280;
      const dy = math.max(0, math.abs(hit.v - v) * 720 - 21);
      cost = dx*dx + dy*dy;
    }
    if (cost >= best) continue;
    let clear = true;
    for (const c of self.props.cover)
      if (segmentBox(c, pos.x, pos.z, p.x, p.z) !== undefined) clear = false;
    if (clear) { best = cost; target = i; }
  }
  if (target < 0 && u === undefined) return;
  s.ammo--;
  s.shots++;
  s.lastTarget = target;
  cooldown = .235;
  supplies(self);
  playSound('shot', { speed: .97 + s.shots % 4 * .022 });
  muzzle(true);
  flash = .115;
  if (target < 0) return;
  const foe = zombie(target);
  const dir = go.get_position(foe.go).sub(pos);
  go.set_rotation(vmath.quat_rotation_y(math.atan2(dir.x, dir.z)), self.go);
  go.set_rotation(vmath.quat_rotation_y(math.atan2(-dir.x, -dir.z)), foe.go);
  fallen[target] = 0;
  s.kills++;
  s.waveKills++;
  progress(s.waveKills, self.props.count);
}

function keepClear(self: Survivor, p: vmath.vector3, isPlayer: boolean) {
  if (isPlayer) self.state.inCover = false;
  for (const c of self.props.cover) {
    const push = separateCircle(c, p.x, p.z, isPlayer ? .34 : .29);
    if (!push) continue;
    p.x += push.x;
    p.z += push.z;
    if (isPlayer) self.state.inCover = true;
  }
  p.y = .18 * math.max(0, math.min(1, (math.abs(p.z) - 4.03) / .2));
}

function evade(self: Survivor) {
  if (recover > 0 || !(left || right || forward || back || self.state.steering)) return;
  self.state.dodges++;
  dodge = .19;
  recover = 1.2;
  invulnerable = math.max(invulnerable, .36);
  show('dash', true);
}

function pause(self: Survivor, paused: boolean) {
  clearControls(self);
  self.state.paused = paused;
  outcome(paused ? 'paused' : 'playing', self.props);
}

function pointers(self: Survivor) {
  const input=pointer.read();
  if (!input) return;
  const s = self.state;
  if (s.done) {
    for (const p of input.contacts) if (p.pressed) return reset(self);
    return;
  }
  if (pauseTap(self.props.pad, input.contacts, s.paused)) return pause(self, !s.paused);
  if (s.paused) return;
  let aim = input.contacts[0].pressed ? input.contacts[0] : undefined;
  if (input.touch) {
    const pad = controls(self.props.pad,input.contacts);
    stickX=pad.x;
    stickY=pad.y;
    touchFire=pad.held.fire === true;
    s.steering = stickX !== 0 || stickY !== 0;
    if (s.steering || touchFire) s.active = true;
    if (pad.pressed.dodge) evade(self);
    if (pad.pressed.reload) reload(self);
    aim=pad.tap;
  }
  if (aim) {
    s.active=true;
    if (s.incoming && !s.supplied) autoWalk=true;
    else shoot(self,aim.x/1280,aim.y/720);
  }
}

export default defineScript<Survivor['props'], Survivor['state']>({
  init(self) { method.reset(); reset(self); },
  onInput(self, key, action) {
    if (key === hash('unplug')) method.reset();
    else method.push(action);
    if (key === hash('restart') && action.pressed) return reset(self);
    if (key === hash('aim') || key === hash('fingers')) return pointer.push(action);
    const s = self.state;
    if (s.done) return;
    if (key === hash('unplug')) return s.active ? pause(self,true) : clearControls(self);
    if (key === hash('pause') && action.pressed) return pause(self, !s.paused);
    if (s.paused) return;
    if (walk.push(key,action.value) || aim.push(key,action.value)) return;
    if (key === hash('left')) left = !action.released;
    if (key === hash('right')) right = !action.released;
    if (key === hash('forward')) forward = !action.released;
    if (key === hash('back')) back = !action.released;
    if (key === hash('fire')) trigger = !action.released;
    if (left || right || forward || back || trigger) s.active = true;
    if (!action.pressed) return;
    if (key === hash('fire')) shoot(self);
    if (key === hash('reload')) reload(self);
    if (key === hash('dodge')) dodgePressed = true;
  },
  onInputFocus(self,active) { if (!active) clearControls(self); },
  onWindow(self,event) {
    if (!interrupted(event)) return;
    if (self.state.active && !self.state.done) pause(self, true);
    else clearControls(self);
  },
  update(self, dt) {
    const s = self.state;
    s.method = selectDevice(self.props.pad, !s.paused && !s.done);
    pointers(self);
    const move = walk.read(), target = aim.read(.25);
    const walking = move.x !== 0 || move.y !== 0;
    const aiming = target.x !== 0 || target.y !== 0;
    s.steering = walking || stickX !== 0 || stickY !== 0;
    if (walking || aiming) s.active = true;
    // All axes for this frame have arrived, regardless of action order.
    if (dodgePressed) { dodgePressed = false; evade(self); }
    if (!s.active || s.paused || (s.done && s.grounded === s.kills && flash <= 0)) return;
    elapsed += dt;
    cooldown -= dt;
    recover -= dt;
    if (dodge > 0) {
      dodge -= dt;
      if (dodge <= 0) show('dash', false);
    }
    if (invulnerable > 0) {
      invulnerable -= dt;
      if (invulnerable <= 0) show('hit', false);
    }
    if (flash > 0) {
      flash = math.max(0, flash - dt);
      if (flash === 0) muzzle(false);
    }
    if (s.reloading) {
      refill -= dt;
      if (refill <= 0) {
        s.ammo = clip;
        s.reloading = false;
        supplies(self);
      }
    }
    if (s.incoming && s.supplied) {
      respite -= dt;
      if (respite <= 0) startWave(self, 2);
    }
    if (aiming && !s.done) shoot(self,undefined,undefined,target);
    else if ((trigger || touchFire) && !s.done) shoot(self);
    const pos = go.get_position(self.go);
    const x = walking ? move.x : s.steering ? stickX : (right ? 1 : 0) - (left ? 1 : 0);
    const y = walking ? move.y : s.steering ? stickY : (forward ? 1 : 0) - (back ? 1 : 0);
    const speed = s.done ? 0 : (!s.steering && x !== 0 && y !== 0 ? 1.5 : 2.12) * (dodge > 0 ? 2.7 : 1);
    const response = 1 - math.exp(-16 * dt);
    const dx = self.props.cache.x - pos.x, dz = self.props.cache.z - pos.z;
    const d = math.sqrt(dx * dx + dz * dz);
    if (x !== 0 || y !== 0) autoWalk = false;
    if (s.incoming && !s.supplied && d < .82) {
      s.supplied = true;
      autoWalk = false;
      beacon(false);
      show('incoming', true);
      show('hit', false);
      s.ammo = clip;
      s.health = 3;
      s.reloading = false;
      supplies(self);
      playSound('reload', { speed: 1.22 });
      respite = 1.45;
    }
    const aimX = autoWalk ? dx * 3 / d : (x - y) * speed;
    const aimZ = autoWalk ? dz * 3 / d : -(x + y) * speed;
    vx += (aimX - vx) * response;
    vz += (aimZ - vz) * response;
    const travel = math.sqrt(vx*vx + vz*vz);
    pos.x = math.max(-4.5, math.min(4.9, pos.x + vx * dt));
    pos.z = math.max(-3.9, math.min(3.91, pos.z + vz * dt));
    keepClear(self, pos, true);
    go.set_position(pos, self.go);
    if (travel > .25 && flash === 0) go.set_rotation(vmath.quat_rotation_y(math.atan2(vx, vz)), self.go);
    stride += math.min(4, travel) * dt * 3.8;
    const step = math.sin(stride) * math.min(travel, 4) * .103;
    pose('survivor', step, s.done && !s.won ? -1.3 : -.075 * flash / .115 + (dodge > 0 ? .38 : 0),
      .095 * step * step, s.reloading ? .74 * math.sin(refill * 3) : 0);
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
        if (previous < duration * impact && t >= impact) playSound('thud', { speed: .92 + .04 * (i % 5) });
        if (fallen[i] === duration) {
          s.grounded++;
          if (!s.done && s.waveKills === self.props.count && s.grounded === s.kills) {
            if (s.wave === 1) {
              s.incoming = true;
              beacon(true);
            } else {
              s.done = s.won = true;
              outcome('won',self.props);
            }
          }
        }
        continue;
      }
      if (s.done) continue;
      const dir = pos.sub(from);
      const distance = math.max(.001, math.sqrt(dir.x*dir.x + dir.z*dir.z));
      if (distance < .66 && invulnerable <= 0) {
        s.health--;
        invulnerable = 1.4;
        show('hit', true);
        playSound('growl', { speed: 1 + .06 * s.health });
        supplies(self);
        if (s.health === 0) {
          s.done = true;
          outcome('lost',self.props);
          continue;
        }
      }
      // Avoid stacking all the attackers on a single point.
      const speed = (.53 + .07 * (i % 4)) * (s.wave === 2 ? 1.24 : 1);
      let dx = dir.x / distance * speed, dz = dir.z / distance * speed;
      for (const c of self.props.cover) {
        const corner = boxDetour(c, from.x, from.z, pos.x, pos.z, .29);
        if (!corner) continue;
        s.flanked = true;
        const u = corner.x-from.x, v = corner.z-from.z;
        const k = math.min(speed / math.max(.001, math.sqrt(u*u + v*v)), 1 / math.max(dt, .001));
        dx = u*k;
        dz = v*k;
        break;
      }
      for (let j = 0; j < self.props.count; j++) {
        if (j === i || fallen[j] >= 0) continue;
        const other = go.get_position(zombie(j).go);
        const ux = from.x - other.x, uz = from.z - other.z;
        const d2 = ux*ux + uz*uz;
        if (d2 > .00001 && d2 < .64) {
          const weight = (.8 - math.sqrt(d2)) * 3.4;
          dx += ux * weight; dz += uz * weight;
        }
      }
      const next = from.add(vmath.vector3(dx * dt, 0, dz * dt));
      keepClear(self, next, false);
      go.set_position(next, foe.go);
      const facing = vmath.quat_rotation_y(math.atan2(dx, dz));
      go.set_rotation(vmath.slerp(1 - math.exp(-10 * dt), go.get_rotation(foe.go), facing), foe.go);
      const gait = math.sin(elapsed * (5 + i % 3) + i);
      pose('zombie' + i, .22 * gait, .045 * gait, .027 * gait * gait, .09 * gait);
    }
  },
});
