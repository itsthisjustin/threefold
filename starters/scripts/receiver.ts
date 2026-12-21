import { pickingFrame, projectPoint } from 'threefold/stdlib/picking';
import { defineScript, emit, meshes, object, Obj, playSound, setLight, setSoundVolume, stopSound } from 'threefold/runtime';
import { inventory } from 'threefold/stdlib/inventory';
import { setFrame } from 'threefold/stdlib/atlas';
import * as view from './inspection';

type Station = { khz:number; x:number };
type Props = { view:view.Inspection; stations:Station[]; target:number };
type State = view.Focus & {
  powered:boolean; linked:boolean; channel:number; frequency:number; failures:number;
  status:number; offset:number; settled:boolean;
};
type Radio = Obj<Props,State>;

function status(self:Radio, index:number) {
  self.state.status = index;
  setFrame(meshes(object('dialScreen')!)[0].url,2,4,index,0);
}
function select(self:Radio, channel:number) {
  const s = self.state, stations = self.props.stations;
  s.channel = (channel+stations.length)%stations.length;
  s.frequency = stations[s.channel].khz;
  s.settled = false;
  status(self,3);
  playSound('relay',{speed:1.12+s.channel*.05,volume:.29});
  const drift = math.abs(s.channel-self.props.target);
  setSoundVolume('carrier',math.min(.35,.054+drift*.086));
}
function dial(self:Radio, dt:number) {
  const s = self.state, stops = self.props.stations;
  const dest = stops[s.channel].x-stops[0].x;
  s.offset += (dest-s.offset)*(1-math.exp(-22*dt));
  s.settled = math.abs(dest-s.offset)<.0009;
  if (s.settled) s.offset = dest;
  const needle = object('dialNeedle')!;
  go.set_position(needle.base_pos.add(vmath.vector3(s.offset,0,0)),needle.go);
  go.set_rotation(vmath.quat_rotation_z(-s.offset*10.7),object('dialKnob')!.go);
}
function close(self:Radio) {
  if (self.state.powered && !self.state.linked) stopSound('carrier');
  view.leave(self);
}
export default defineScript<Props,State>({
  init(self) {
    view.reset(self);
    const s = self.state;
    s.powered = s.linked = false;
    s.failures = s.channel = s.offset = 0;
    s.frequency = self.props.stations[0].khz;
    status(self,0);
    dial(self,0);
    setLight('dialGlow',.018,[1,.474,.107]);
  },
  onUse(self) {
    const s = self.state;
    view.inspect(self);
    if (!object('terminal')!.state.accepted) { status(self,2); return 'read_dispatch'; }
    if (s.linked) { status(self,object('terminal')!.state.complete ? 7 : 6); return 'connected'; }
    if (!s.powered) {
      if (!inventory.remove('fuse')) { status(self,1); return 'needs_fuse'; }
      s.powered = true;
      emit(self,'fuse_installed');
      setLight('dialGlow',.061);
    }
    playSound('carrier');
    select(self,s.channel);
    return 'tuning';
  },
  onInput(self,key,action) {
    if (!self.state.focused || self.state.leaving) return;
    const control=view.input(key,action);
    if (control===hash('tuneUp')) command(self,hash('right'));
    else if (control===hash('tuneDown')) command(self,hash('left'));
    else if (control!==undefined) command(self,control);
  },
  update(self,dt) {
    const p=view.press(self);
    if (p) {
      if (self.state.linked || !self.state.powered) close(self);
      else if (p.y>126) tuneAt(self,p.x/1280,p.y/720);
      else if (p.x>184 && p.x<401) close(self);
      else if (p.x>=401 && p.x<638) command(self,hash('left'));
      else if (p.x>=638 && p.x<872) command(self,hash('right'));
      else if (p.x>=872 && p.x<1108) command(self,hash('use'));
    }
    view.update(self,dt);
    if (!self.state.settled) dial(self,dt);
  },
});

// Use the receiver's transform and the printed tuning stops, so every
// seed, channel count and band is directly playable on the scale.
function tuneAt(self:Radio,u:number,v:number) {
  const camera=self.props.view;
  const point=(p:number[])=>({x:p[0],y:p[1],z:p[2]});
  const lens=pickingFrame({eye:point(camera.eye),target:point(camera.target),fov:math.rad(camera.fov)},16/9);
  const base=go.get_world_position(self.go), rotation=go.get_world_rotation(self.go);
  let best=-1, distance=.055;
  for (let i=0;i<self.props.stations.length;i++) {
    const localPoint=vmath.vector3(self.props.stations[i].x,.31,.16);
    const projected=projectPoint(lens,base.add(vmath.rotate(rotation,localPoint)));
    if (!projected || math.abs(projected.v-v)>.12) continue;
    const d=math.abs(projected.u-u);
    if (d<distance) { distance=d; best=i; }
  }
  if (best>=0) select(self,best);
}

function command(self:Radio,key:hash) {
  const s=self.state;
  if (key===hash('flashlight')) return close(self);
  if (s.linked || !s.powered) {
    if (key===hash('use')) close(self);
    return;
  }
  if (key===hash('left') || key===hash('right')) {
    select(self,s.channel+(key===hash('left') ? -1 : 1));
  } else if (key===hash('use')) {
    if (s.channel!==self.props.target) {
      s.failures++;
      status(self,4);
      playSound('relay',{speed:.67});
      emit(self,'no_reply',{khz:s.frequency});
    } else {
      s.linked = true;
      stopSound('carrier');
      playSound('signal');
      setLight('dialGlow',.09,[.32,1,.71]);
      status(self,5);
      emit(self,'signal_locked',{khz:s.frequency});
    }
  }
}
