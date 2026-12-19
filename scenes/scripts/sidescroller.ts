import { defineScript, meshes, object, Obj, playSound, setEnabled } from 'threefold/runtime';
import { stickInput } from 'threefold/stdlib/stick';
import { setFrame } from 'threefold/stdlib/atlas';
import { controls, method, selectDevice, interrupted, outcome, Round, pauseTap, pointer, progress } from './round';

type Spawn = { x:number; y:number; left:boolean; kind:string; first:number; phase:number; speed:number };
type Ranger = Obj<Round & {
  unit:number; columns:number; rows:number; edge:number; far:number; floor:number; reach:number; spawns:Spawn[];
}, {
  x:number; feet:number; vy:number; grounded:boolean; airborne:boolean; leftWall:boolean;
  edge:boolean; crossed:boolean; active:boolean; dashReady:boolean; dashes:number; dashDirection:number;
  health:number; strike:number; attacks:number; blocks:number;
  defeated:number; cleared:number; collected:boolean; leftClear:boolean; unlocked:boolean;
  method:ReturnType<typeof method.read>; paused:boolean; done:boolean; won:boolean; fell:boolean;
}>;
type Foe = { x:number; y:number; turn:number; health:number; stun:number; hit:number; swing:number; knock:number };
const actors:Foe[] = [];
const surfaces:url[] = [], frames:number[] = [];
const enemy = (i:number) => object('enemy'+i)!;
const show = (id:string, on:boolean) => {
  const obj = object(id)!;
  if (!!obj.disabled === on) setEnabled(obj, on);
};
const clamp = (x:number, a:number, b:number) => math.min(b, math.max(a,x));
const attackTime = .21;
const stick = stickInput(hash('moveLeft'), hash('moveRight'));
let left = false, right = false, attacking = false;
let touchLeft = false, touchRight = false, touchStrike = false;
let elapsed = 0, facing = 1, velocity = 0, stride = 0, landing = 0;
let grace = 0, queued = 0, swing = 0, cooldown = 0, dash = 0, charge = 0, immune = 0, spark = 0;

function pose(self:Ranger, actor:number, tile:number) {
  const first = actor === 0 ? 0 : self.props.spawns[actor-1].first;
  if (frames[actor] === tile) return;
  frames[actor] = tile;
  setFrame(surfaces[actor], self.props.columns, self.props.rows, first+tile, first);
}

function place(self:Ranger, actor:Obj, x:number, y:number) {
  go.set_position(vmath.vector3((x-320)*self.props.unit, (180-y)*self.props.unit, actor.base_pos.z), actor.go);
}

function clearControls() {
  stick.clear();
  left = right = attacking = touchLeft = touchRight = touchStrike = false;
  queued = swing = 0;
  pointer.clear();
}

function reset(self:Ranger) {
  clearControls();
  self.state.paused = false;
  facing = 1;
  elapsed = velocity = stride = landing = queued = cooldown = swing = dash = charge = immune = spark = 0;
  grace = .105;
  const s = self.state;
  s.x = 260;
  s.feet = 256;
  s.health = 3;
  s.vy = s.defeated = s.cleared = s.strike = s.blocks = s.dashes = s.dashDirection = s.attacks = 0;
  s.active = s.done = s.won = s.fell = s.unlocked = s.leftClear = s.airborne = s.collected = false;
  s.crossed = s.leftWall = s.edge = false;
  s.grounded = s.dashReady = true;
  const count = self.props.spawns.length;
  for (let i = 0; i <= count; i++) {
    const node = i === 0 ? self : enemy(i-1);
    surfaces[i] = meshes(node)[0].url;
    frames[i] = -1;
    pose(self, i, 0);
    go.set_position(node.base_pos,node.go);
    go.set_rotation(node.base_rot,node.go);
    go.set_scale(1,node.go);
    setEnabled(node,true);
    if (i > 0) {
      const spawn = self.props.spawns[i-1];
      actors[i-1] = { x:spawn.x, y:spawn.y, turn:spawn.left ? 1 : -1,
        health:spawn.kind === 'guard' ? 2 : 1, stun:0, hit:-1, swing:-1, knock:0 };
    }
  }
  for (const id of ['slash','cross','returnHint','finish','sealGate','heartGem','spark']) show(id,false);
  for (const id of ['ready','life0','life1','life2']) show(id,true);
  go.set(surfaces[0],'emissive',vmath.vector4(1,1,1,0));
  progress(0,count);
  outcome('start',self.props);
}

function flash(self:Ranger, x:number, y:number) {
  spark = .17;
  show('spark',true);
  place(self,object('spark')!,x,y);
  go.set_scale(.6,object('spark')!.go);
}

function movement(self:Ranger, dt:number, axis:number) {
  const s = self.state, p = self.props;
  const dx = axis || (right || touchRight ? 1 : 0) - (left || touchLeft ? 1 : 0);
  if (dx !== 0 && (dash <= 0 || dash === .185)) facing = dx > 0 ? 1 : -1;
  if (dash === .185) s.dashDirection = facing;
  if (queued > 0 && grace > 0) {
    s.vy = -312;
    s.grounded = false;
    queued = grace = landing = 0;
    playSound('leap');
  }
  queued = math.max(0,queued-dt);
  dash = math.max(0,dash-dt);
  charge = math.max(0,charge-dt);
  if (charge === 0 && !s.dashReady) {
    s.dashReady = true;
    show('ready',true);
  }
  velocity += (dx*154 - velocity)*(1 - math.exp(-24*dt));
  const prev = s.feet;
  s.x = clamp(s.x + (dash > 0 ? 428*facing : velocity)*dt,28,610);
  s.feet += (s.vy + 280*dt)*dt;
  s.vy += 560*dt;
  const floor = s.x <= p.edge ? 256 : s.x >= p.far ? p.floor : 500;
  landing = math.max(0,landing-dt);
  if (prev <= floor && s.feet >= floor) {
    if (!s.grounded) landing = .16;
    s.grounded = true;
    grace = .105;
    s.feet = floor;
    s.vy = 0;
  } else {
    s.grounded = false;
    grace = math.max(0,grace-dt);
  }
  s.leftWall = s.x <= 34;
  s.edge = s.x >= p.edge-31 && s.x <= p.edge;
  s.crossed = s.x >= p.far;
  s.airborne = s.feet < 207;
  cooldown -= dt;
  s.strike = math.max(0,s.strike-dt);
  if ((attacking || touchStrike || swing > 0) && cooldown <= 0) {
    swing = 0;
    s.strike = attackTime;
    cooldown = .365;
    s.attacks++;
    playSound('blade',{speed:.95 + .045*(s.attacks%4)});
  }
  swing = math.max(0,swing-dt);
  stride += math.abs(velocity)*dt*.071;
  const run = s.grounded && math.abs(velocity)>12;
  const turn = vmath.quat_rotation_y(facing < 0 ? math.pi : 0);
  const arc = 1-s.strike/attackTime;
  const squash = .12*math.sin(math.pi*landing/.16);
  const bob = run ? 1.8*math.abs(math.sin(stride*1.57)) : 0;
  const tile = s.strike>0 ? arc<.53 ? 6 : 7 : !s.grounded ? 5 : run ? 1+math.floor(stride)%4 : 0;
  pose(self,0,tile);
  place(self,self,s.x,s.feet-19+19*squash-bob);
  go.set_scale(vmath.vector3(1+squash*.4,1-squash,1),self.go);
  go.set_rotation(turn.mul(vmath.quat_rotation_z(dash > 0 ? -.43 : run ? -.08 : 0)),self.go);
  show('slash',s.strike>0);
  if (s.strike>0) {
    const slash = object('slash')!;
    const reach = p.reach - 28 + 11*math.sin(arc*math.pi);
    go.set_rotation(turn.mul(vmath.quat_rotation_z(.74-arc*1.2)),slash.go);
    place(self,slash,s.x+reach*facing,s.feet-47+arc*33);
  }
  immune = math.max(0,immune-dt);
  const glow = dash>0 ? 3 : immune>0 && math.floor(immune*14)%2===0 ? .33 : 1;
  go.set(surfaces[0],'emissive',vmath.vector4(glow,glow,glow,0));
}

// Each enemy commits to an attack on its own clock. A bat dives below
// sword height, a hound springs forward, and a guard absorbs the first hit.
function encounter(self:Ranger, dt:number) {
  const s = self.state, p = self.props;
  let leftAlive = false;
  for (let i=0; i<p.spawns.length; i++) {
    const spawn = p.spawns[i], a = actors[i], node = enemy(i);
    if (a.hit >= 0) {
      if (a.hit >= 1) continue;
      a.hit = math.min(1,a.hit+dt/.41);
      const t = a.hit;
      place(self,node,a.x+40*a.knock*t,a.y-94*t+111*t*t);
      go.set_rotation(vmath.quat_rotation_z(-a.knock*t*1.65),node.go);
      go.set_scale(math.max(.02,1-t*t),node.go);
      if (t === 1) { setEnabled(node,false); s.cleared++; }
      continue;
    }
    if (spawn.left) leftAlive = true;
    const bat = spawn.kind==='bat', guard = spawn.kind==='guard';
    const floor = spawn.left ? 256 : p.floor;
    const phase = elapsed + spawn.phase;
    // Off-bank patrols hold their formation instead of piling up at the lip.
    const patrol = spawn.left ? s.x > p.edge+14 : s.x < p.far-14;
    const dx = (patrol ? spawn.x + 8*math.sin(phase*2) : s.x) - a.x;
    a.stun = math.max(0,a.stun-dt);
    if (a.stun <= 0) {
      if (!patrol && math.abs(dx)>1) a.turn = dx>0 ? 1 : -1;
      const lunge = !guard && !bat && math.sin(phase*4)>.77;
      const speed = spawn.speed * (lunge ? 1.96 : 1);
      const dist = math.max(0,math.abs(dx) - (patrol ? 0 : guard ? 28 : bat ? 3 : 9));
      a.x += math.min(speed*dt,dist)*a.turn;
      if (bat) {
        const swoop = patrol ? 0 : math.max(0,math.sin(phase*(2.49 + spawn.speed*.013)));
        a.y = spawn.y + 6*math.sin(phase*5) + (floor-29-spawn.y)*swoop*swoop;
      } else if (!guard) {
        a.y = spawn.y - 9*math.max(0,math.sin(phase*4));
      }
    } else a.x += 70*a.knock*dt;
    a.x = clamp(a.x,spawn.left ? 30 : p.far+11,spawn.left ? p.edge-11 : 603);
    const tile = math.floor(phase*(bat ? 12 : guard ? 6 : 10))%8;
    pose(self,i+1,tile);
    go.set_rotation(vmath.quat_rotation_y(a.turn>0 ? math.pi : 0).mul(
      vmath.quat_rotation_z(a.stun>0 ? -.26 : 0)),node.go);
    place(self,node,a.x,a.y);
    const x = a.x-s.x, y = math.abs(a.y-(s.feet-19));
    if (s.strike>0 && a.swing !== s.attacks && x*facing >= -19 && x*facing < p.reach && y<(bat ? 54 : 41)) {
      a.swing = s.attacks;
      a.knock = facing;
      a.health--;
      flash(self,a.x,a.y);
      if (a.health>0) {
        a.stun = .31;
        s.blocks++;
        playSound('parry');
      } else {
        a.hit = 0;
        s.defeated++;
        progress(s.defeated,p.spawns.length);
      }
    } else if (math.abs(x) < (guard ? 39 : 17) && y < 22 && a.stun<=0 && immune<=0) {
      s.health--;
      show('life'+s.health,false);
      immune = 1.15;
      flash(self,s.x,s.feet-18);
      playSound('parry',{speed:.72});
      if (s.health === 0) break;
    }
  }
  s.leftClear = !leftAlive;
  if (s.leftClear && !s.collected) {
    const heart = object('heartGem')!;
    if (math.abs(s.x-241)<18 && math.abs(s.feet-256)<32) {
      s.collected = true;
      if (s.health<3) { show('life'+s.health,true); s.health++; }
      show('heartGem',false);
      playSound('seal',{speed:1.45,volume:.32});
    } else {
      show('heartGem',true);
      place(self,heart,241,226+3*math.sin(elapsed*5));
    }
  }
  if (!s.unlocked && s.cleared === p.spawns.length) {
    s.unlocked = true;
    show('sealGate',true);
    playSound('seal');
  }
  if (s.unlocked) place(self,object('sealGate')!,600,p.floor-31+4*math.sin(elapsed*4));
  show('finish',s.unlocked);
  show('cross',s.leftClear && s.x<p.edge && !s.unlocked);
  show('returnHint',!s.leftClear && s.crossed);
}

function startDash(self:Ranger) {
  const s = self.state;
  if (!s.dashReady) return;
  dash = .185;
  charge = .94;
  immune = math.max(immune,.29);
  s.dashes++;
  s.dashReady = false;
  show('ready',false);
  playSound('blade',{speed:1.43});
}

function pause(self:Ranger, paused:boolean) {
  clearControls();
  self.state.paused = paused;
  outcome(paused ? 'paused' : 'playing', self.props);
}

function pointers(self:Ranger) {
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
    const p=input.contacts[0];
    touchStrike = !p.released;
    if (p.pressed) { s.active=true; swing=.15; }
    return;
  }
  const {held,pressed} = controls(self.props.pad,input.contacts);
  touchLeft = held.left === true;
  touchRight = held.right === true;
  touchStrike = held.strike === true;
  if (touchLeft || touchRight || touchStrike || pressed.jump || pressed.dash) s.active=true;
  if (pressed.jump) queued=.14;
  if (pressed.strike) swing=.15;
  if (pressed.dash) startDash(self);
}

export default defineScript<Ranger['props'], Ranger['state']>({
  init(self) { method.reset(); reset(self); },
  onInput(self,key,action) {
    const s = self.state;
    if (key === hash('unplug')) method.reset();
    else method.push(action);
    if (key === hash('restart') && action.pressed) return reset(self);
    if (key === hash('fingers') || key === hash('tap')) return pointer.push(action);
    if (s.done) return;
    if (key === hash('unplug')) return s.active ? pause(self,true) : clearControls();
    if (key === hash('pause') && action.pressed) return pause(self, !s.paused);
    if (s.paused) return;
    if (stick.push(key,action.value)) return;
    if (key === hash('left')) left = !action.released;
    if (key === hash('right')) right = !action.released;
    if (key === hash('attack')) attacking = !action.released;
    if (!action.pressed) return;
    s.active = true;
    if (key === hash('jump')) queued = .14;
    if (key === hash('attack')) swing = .15;
    if (key === hash('dash')) startDash(self);
  },
  onInputFocus(_self,active) { if (!active) clearControls(); },
  onWindow(self,event) {
    if (!interrupted(event)) return;
    if (self.state.active && !self.state.done) pause(self, true);
    else clearControls();
  },
  update(self,dt) {
    const s = self.state;
    s.method = selectDevice(self.props.pad, !s.paused && !s.done);
    pointers(self);
    const axis = stick.read().x;
    if (s.paused || s.done) return;
    if (axis !== 0) s.active = true;
    if (!s.active) return;
    elapsed += dt;
    if (spark>0) {
      spark = math.max(0,spark-dt);
      go.set_scale(.58+(.17-spark)*4,object('spark')!.go);
      if (spark===0) show('spark',false);
    }
    movement(self,dt,axis);
    encounter(self,dt);
    s.fell = s.feet>360;
    s.won = s.unlocked && s.grounded && s.x>583;
    if (s.fell || s.health===0 || s.won) {
      s.done = true;
      for (const id of ['slash','returnHint','cross','finish','spark']) show(id,false);
      outcome(s.won ? 'won' : 'lost',self.props);
    }
  },
});
