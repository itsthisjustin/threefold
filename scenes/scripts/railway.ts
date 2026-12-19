import { setFrame } from 'threefold/stdlib/atlas';
import { inputMethod, InputMethod } from 'threefold/stdlib/input';
import { pointerInput } from 'threefold/stdlib/pointer';
import { defineScript, emit, meshes, object, Obj, playAnimation, playSound, save, seekAnimation, setCamera, setEnabled,
  setSoundVolume, stopSound } from 'threefold/runtime';
import { polyline, RoutePoint } from 'threefold/stdlib/arc-length';
import { pickingFrame, screenRay, projectPoint, Lens, PickingFrame } from 'threefold/stdlib/picking';
import { heightfieldVertices } from 'threefold/stdlib/heightfield';
import { litVertices, replaceMesh } from 'threefold/stdlib/dynamic';
import { walkGrid } from 'threefold/stdlib/grid';

interface Dispatch {
  routes: { knots: RoutePoint[]; stop: number; crossing: number; farBank: number }[];
  map: Lens;
  orders: number[];
  home: number;
  coupler: number;
  fork: number;
  spread: number;
  end: number;
  slide: {cell:number; heights:number[]; colors:number[][]};
}
type Engine = Obj<Dispatch, {
  method:InputMethod;
  branch:number; target:number; delivered:number; wrong:number;
  moving:boolean; home:boolean; locked:boolean; returning:boolean; halted:boolean;
  tipping:boolean; rolling:boolean;
  aboard:boolean; settled:boolean; won:boolean; unloaded:boolean;
  blocked:boolean; remaining:number; dug:number; columns:number[];
  crossing:boolean; signaled:boolean; whistles:number;
}>;
const messages=['signal','sounded','clear','idle','rolling','committed','committedShop','braking','unloading','received','rejected','reverse','finished'];
let tracks:ReturnType<typeof polyline>[]=[], frame:PickingFrame;
let distance=0,speed=0,ride=0,dockView=0,stopTime=0,t=0,digDelay=0;
let throttle=false,excavating=false,running=false;
let field:hash;
const heights:number[]=[];
const pointer=pointerInput();
const method=inputMethod();
const captions=['millButton','toMill','marketButton','toMarket','depart','halt','excavate','reset','horn','soundNow','ride','map','victory','clear'];

function prompts(self:Engine) {
  const next=method.read();
  if (next===self.state.method) return;
  self.state.method=next;
  const row=next==='keys'?0:next==='touch'?1:2;
  for (const id of captions) setFrame(meshes(object(id)!)[0].url,1,3,row,0);
}

function show(id:string,on:boolean) {
  const o=object(id)!;
  if (o.disabled !== !on) setEnabled(o,on);
}
function hud(self:Engine) {
  const s=self.state;
  const status=s.won?'finished':s.tipping?(s.unloaded?'received':'unloading'):stopTime>0?'rejected':
    s.returning?'reverse':s.crossing?s.signaled?'sounded':'signal':s.remaining>0?'clear':!throttle?s.home?'idle':'braking':
    s.locked?s.branch===0?'committed':'committedShop':'rolling';
  for(const id of messages) show(id,status===id);
  for(let i=0;i<2;i++) show('order'+i,s.target===i);
  for(let i=0;i<3;i++) show('stamp'+i,i<s.delivered);
  const manual=!s.tipping && !s.returning && !s.won && stopTime===0;
  show('depart',manual && !throttle);
  show('halt',manual && throttle);
  show('excavate',s.remaining>0);
  show('reset',s.remaining===0 && s.home);
  show('horn',manual && s.remaining===0 && !s.home);
  show('soundNow',s.crossing && !s.signaled);
  for(let i=0;i<3;i++) show('badge'+i,s.won && s.whistles>i);
  show('marketButton',manual && s.branch===0);
  show('millButton',manual && s.branch===1);
  show('toMill',manual && s.branch===0);
  show('toMarket',manual && s.branch===1);
  show('ride',!s.won && !s.tipping && !s.aboard);
  show('map',!s.won && !s.tipping && s.aboard);
  show('victory',s.won);
  // Transfer ownership to the stationary bin at the final pose. The
  // returning wagon carries its bed and gate back, leaving the fruit here.
  for(let i=0;i<8;i++) show('apple'+i,!s.unloaded);
  for(let i=0;i<2;i++) show('received'+i,s.unloaded && s.branch===i);
  go.set_rotation(vmath.quat_rotation_z(s.branch===0?.72:-.72),object('points')!.go);
}

// The same face writer supplies the initial Three.js geometry and the
// resized Defold mesh. Only changed terrain needs a new vertex block.
function rebuild(self:Engine) {
  const count=heightfieldVertices(heights,3);
  show('slide',count>0);
  if (count===0) return;
  const block=litVertices(count);
  const cell=self.props.slide.cell;
  let v=0;
  heightfieldVertices(heights,3,(x,y,z,nx,ny,nz,i,layer)=>{
    const p=v*3, c=v*4;
    block.position[p]=x*cell;block.position[p+1]=y*cell;block.position[p+2]=z*cell;
    block.normal[p]=nx;block.normal[p+1]=ny;block.normal[p+2]=nz;
    const color=self.props.slide.colors[ny===1 && layer===2 ? 4+i%2 : (i+layer*2)%4];
    block.color[c]=color[0];block.color[c+1]=color[1];block.color[c+2]=color[2];block.color[c+3]=1;
    v++;
  });
  replaceMesh(field,block,[0,0,0,3*cell,3*cell,3*cell]);
}

function dig(self:Engine,column=-1) {
  const s=self.state;
  if (s.remaining===0) return;
  if (column<0) {
    column=0;
    for (let i=1;i<9;i++) if (heights[i]>heights[column]) column=i;
  }
  if (heights[column]<=0) return;
  heights[column]--;
  s.remaining--;
  s.dug++;
  rebuild(self);
  if (s.remaining===0) {
    s.blocked=false;
    emit(self,'track_clear');
    playSound('bell');
  } else playSound('switch',{volume:.32,speed:.76+.035*(column%3)});
  hud(self);
  save();
}
function choose(self:Engine,branch:number) {
  if (self.state.locked || self.state.branch===branch) return;
  self.state.branch=branch;
  save();
  playSound('switch');
  hud(self);
}
function cancelInput() {
  excavating=false;
  pointer.clear();
}
function command(self:Engine,action:hash) {
  const s=self.state;
  if (action===hash('restart') || (s.won && action===hash('go'))) return restart(self);
  if (s.tipping || s.won) return;
  if (action===hash('ride')) {
    s.aboard=!s.aboard;
    s.settled=false;
    hud(self);
  }
  if (action===hash('whistle') && s.crossing && !s.signaled){
    playSound('whistle',{speed:1.11});
    s.signaled=true;
    emit(self,'crossing_signal',{branch:s.branch});
    hud(self);
  }
  if (action===hash('mill')) choose(self,0);
  if (action===hash('market')) choose(self,1);
  if (action===hash('go') && stopTime===0 && !s.returning) {
    throttle=!throttle;
    playSound(throttle?'whistle':'switch');
    hud(self);
  }
}

function tap(self:Engine,x:number,y:number) {
  const s=self.state;
  if (s.won) return restart(self);
  if (y>=21 && y<=99) {
    if(x>=172 && x<=334) command(self,hash('mill'));
    if(x>=343 && x<=521) command(self,hash('market'));
    if(x>=534 && x<=746) command(self,hash('go'));
    if(x>=758 && x<=920) { if (s.remaining>0) dig(self); else if (s.home) restart(self); else command(self,hash('whistle')); }
    if(x>=929 && x<=1117) command(self,hash('ride'));
    return;
  }
  const u=x/1280,v=y/720;
  if(s.remaining>0){
    const p=object('slide')!.base_pos,scale=1/self.props.slide.cell;
    const ray=screenRay(frame,u,v),a=ray.origin,d=ray.direction;
    const hit=walkGrid((a.x-p.x)*scale,(a.y-p.y)*scale,(a.z-p.z)*scale,
      d.x*scale,d.y*scale,d.z*scale,50,(i,j,k)=>{
        if (i<0 || i>=3 || k<0 || k>=3 || j<0 || j>=heights[i+k*3]) return false;
        dig(self,i+k*3);
        return true;
      });
    if (hit) return;
  }
  if (s.aboard || !s.settled) return;
  for (let i=0;i<2;i++){
    const hit=projectPoint(frame,{x:self.props.end,y:.93,z:(2*i-1)*self.props.spread-1.69});
    if(hit && Math.abs(u-hit.u)<.087 && Math.abs(v-hit.v)<.079) choose(self,i);
  }
}

function pose(self:Engine,dt:number) {
  const s=self.state, route=tracks[s.branch], p=route.sample(distance), w=route.sample(distance-self.props.coupler);
  go.set_position(vmath.vector3(p.x,p.y,p.z),self.go);
  go.set_rotation(vmath.quat_rotation_y(math.atan2(p.dx,p.dz)),self.go);
  const wagon=object('wagon')!.go;
  go.set_position(vmath.vector3(w.x,w.y,w.z),wagon);
  go.set_rotation(vmath.quat_rotation_y(math.atan2(w.dx,w.dz)),wagon);
  const spin=vmath.quat_rotation_x((distance-self.props.home)/.225);
  for(const name of ['drive0','drive1','drive2','trail0','trail1']) go.set_rotation(spin,object(name)!.go);
  go.set_rotation(vmath.quat_rotation_z(.454-t*.53),object('sails')!.go);
  for(let i=0;i<4;i++){
    const u=(i*.25+t*.51)%1, puff=object('steam'+i)!.go;
    go.set_position(vmath.vector3(-.12*u,1.79+1.34*u,.629-u*(.58+.23*speed)),puff);
    go.set_scale(Math.max(.01,(.86+u)*math.min(1,(1-u)*4,u*10)),puff);
  }
  ride=Math.max(0,Math.min(1,ride+(s.aboard?dt:-dt)*1.56));
  s.settled=ride===(s.aboard?1:0);
  const k=ride*ride*(3-2*ride), camera=self.props.map;
  // Interpolate the eye and look-at together. A small lateral offset gives
  // a view past the chimney and the steam on the right of the cab.
  let eye=vmath.vector3(camera.eye.x*(1-k)+(p.x-.225*p.dx-.482*p.dz)*k,
    camera.eye.y*(1-k)+(p.y+1.552)*k,
    camera.eye.z*(1-k)+(p.z-.225*p.dz+.482*p.dx)*k);
  let target=vmath.vector3(camera.target.x*(1-k)+(p.x+p.dx*5)*k,
    camera.target.y*(1-k)+(p.y+1.124)*k,
    camera.target.z*(1-k)+(p.z+p.dz*5)*k);
  let fov=camera.fov!*(1-k)+1.2*k;
  dockView=Math.max(0,Math.min(1,dockView+(s.tipping?dt:-dt)*1.7));
  if (dockView>0) {
    const blend=dockView*dockView*(3-2*dockView);
    const x=self.props.end-self.props.coupler,z=(2*s.branch-1)*self.props.spread;
    eye=eye.add(vmath.vector3(x-2.85,3.49,z+4.45).sub(eye).mul(blend));
    target=target.add(vmath.vector3(x+.32,.958,z+.54).sub(target).mul(blend));
    fov+=(.787-fov)*blend;
  }
  setCamera({eye,target,fov,near:.035,viewmodel:true});
  frame=pickingFrame({eye,target,fov},1280/720);
}

function reset(self:Engine) {
  pointer.clear();
  if (running) stopSound('chuff');
  running=throttle=excavating=false;
  distance=self.props.home;
  speed=ride=dockView=stopTime=t=digDelay=0;
  seekAnimation('unload',0,false);
  tracks=self.props.routes.map(route=>polyline(route.knots));
  const s=self.state;
  s.branch=s.delivered=s.wrong=s.dug=s.remaining=s.whistles=0;
  s.columns=heights;
  s.tipping=s.rolling=s.signaled=s.crossing=false;
  s.target=self.props.orders[0];
  s.halted=s.home=true;
  s.won=s.returning=s.unloaded=s.blocked=s.moving=s.aboard=s.locked=false;
  for(let i=0;i<9;i++) {
    heights[i]=self.props.slide.heights[i];
    s.remaining+=heights[i];
  }
  const mesh=meshes(object('slide')!)[0];
  field=go.get(mesh.url,'vertices') as hash;
  rebuild(self);
  pose(self,0);
  hud(self);
}

function restart(self:Engine) {
  reset(self);
  save();
}

// Only store edits and station receipts. Restart any unfinished trip at
// the orchard, with fresh input and no velocity or horn bonus carried over.
function resume(self:Engine) {
  const s=self.state, {orders,slide}=self.props;
  const valid=(n:number,max:number)=>typeof n==='number' && n>=0 && n<=max && n===Math.floor(n);
  if (!valid(s.delivered,orders.length) || !valid(s.whistles,s.delivered) ||
      !valid(s.wrong,1e6) || !valid(s.branch,1) || !s.columns || s.columns.length!==9) return reset(self);
  s.dug=s.remaining=0;
  for(let i=0;i<9;i++){
    const h=s.columns[i];
    if(!valid(h,slide.heights[i])) return reset(self);
    heights[i]=h;
    s.dug+=slide.heights[i]-h;
    s.remaining+=h;
  }
  if (s.remaining>0 && s.delivered>0) return reset(self);
  s.columns=heights;
  s.won=s.delivered===orders.length;
  s.target=orders[s.won ? s.delivered-1 : s.delivered];
  if (s.won) {
    s.branch=s.target;
    s.home=false;
    s.unloaded=s.locked=true;
    distance=self.props.routes[s.branch].stop;
  }
  rebuild(self);
  pose(self,0);
  hud(self);
}

function arrive(self:Engine) {
  const s=self.state;
  throttle=false;
  if(s.target===s.branch){
    s.tipping=true;
    playAnimation('unload');
  }else{
    stopTime=1.28;
    s.wrong++;
    playSound('whistle',{speed:.8});
    emit(self,'wrong_stop',{branch:s.branch});
    save();
  }
}

export default defineScript<Dispatch,Engine['state']>({
  persist:['columns','branch','delivered','wrong','whistles'],
  init(self) { method.reset(); reset(self); prompts(self); },
  onLoad:resume,
  onAnimation(self,event) {
    const s=self.state;
    if (event.clip!=='unload' || !s.tipping) return;
    if (event.type==='animation_finished') {
      s.tipping=s.rolling=false;
      s.won=s.delivered===self.props.orders.length;
      s.returning=!s.won;
      hud(self);
    } else if (event.event==='gate_open') playSound('switch');
    else if (event.event==='fruit_rolling') s.rolling=true;
    else if (event.event==='fruit_settled' && !s.unloaded) {
      s.rolling=false;
      s.delivered++;
      if (s.signaled) s.whistles++;
      s.unloaded=true;
      playSound('bell');
      emit(self,'delivered',{branch:s.branch,loads:s.delivered});
      save();
      hud(self);
    }
  },
  onInput(self,key,action){
    if (key===hash('unplug')) { method.reset(); return cancelInput(); }
    method.push(action);
    if (key===hash('dig')) {
      if (action.released) excavating=false;
      if (action.pressed) { excavating=true;dig(self);digDelay=.167; }
    }
    if (key===hash('tap') || key===hash('fingers')) pointer.push(action);
    else if (action.pressed && key!==undefined) command(self,key);
  },
  onInputFocus(_self,active) { if (!active) cancelInput(); },
  onWindow(_self,event) {
    if (event===window.WINDOW_EVENT_FOCUS_LOST || event===window.WINDOW_EVENT_ICONIFIED) cancelInput();
  },
  update(self,dt) {
    prompts(self);
    const s=self.state;
    const frame=pointer.read();
    if (frame) for (const p of frame.contacts) if (p.pressed) { tap(self,p.x,p.y); break; }
    t+=dt;
    if (excavating && s.remaining>0) {
      digDelay-=dt;
      if(digDelay<=0){dig(self);digDelay+=.167;}
    }
    if(stopTime>0){
      stopTime=Math.max(0,stopTime-dt);
      if (stopTime===0) {
        s.returning=true;
        hud(self);
      }
    }
    const dir=s.returning?-1:1, route=self.props.routes[s.branch];
    const limit=s.returning?self.props.home:s.remaining>0?self.props.home+.866:route.stop;
    const travel=Math.max(0,dir*(limit-distance));
    const top=s.returning?6.5:5.24;
    const requested=(throttle || s.returning) ? Math.min(top,Math.sqrt(2*8*travel)) : 0;
    speed=Math.max(speed-9*dt,Math.min(speed+6.7*dt,requested));
    const move=Math.min(travel,speed*dt);
    distance+=dir*move;
    if(move>0) {
      if (s.home) { s.home=false; hud(self); }
      const crossing=!s.returning && distance>=route.crossing && distance<route.farBank;
      if(crossing!==s.crossing){ s.crossing=crossing; hud(self); }
      if (!s.locked && distance>=self.props.fork-.73) {
        s.locked=true;
        hud(self);
      }
    }
    if(travel<=move+1e-6 && (throttle || s.returning)) {
      distance=limit;
      speed=0;
      if(s.returning){
        seekAnimation('unload',0,false);
        s.target=self.props.orders[s.delivered];
        s.returning=s.unloaded=s.locked=s.signaled=false;
        s.home=true;
      } else if(s.remaining>0){
        throttle=false;
        s.blocked=true;
      } else arrive(self);
      hud(self);
    }
    s.moving=speed>0;
    s.halted=!s.moving;
    if (s.moving && !running) playSound('chuff');
    if (!s.moving && running) stopSound('chuff');
    running=s.moving;
    if(running) setSoundVolume('chuff',.07+speed*.094);
    pose(self,dt);
  },
});
