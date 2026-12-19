// The standard capsule still handles contacts, inventory, desktop controls
// and the tour bridge. This scene adds a touch stick and direct picking.
import { InputMethod } from 'threefold/stdlib/input';
import { setFrame } from 'threefold/stdlib/atlas';
import { method } from './inspection';
import { defineScript, meshes, pick, flashlight, inputFocus, InputAction, Obj, object, player, setEnabled, setFlashlight } from 'threefold/runtime';
import controller, { moveLocal, turn, use, PlayerProps, PlayerState } from 'threefold/stdlib/player';
import { pointerInput, Contact } from 'threefold/stdlib/pointer';
import { pickingFrame, screenRay } from 'threefold/stdlib/picking';
import { radialGain, stickInput } from 'threefold/stdlib/stick';

type Props = PlayerProps & { fov:number };
type State = PlayerState & { method:InputMethod; hint:number; touch:boolean; steering:boolean; lastUse:string };
type Agent = Obj<Props, State>;
const pointer = pointerInput();
const walk = stickInput(hash('walkLeft'),hash('walkRight'),hash('walkBack'),hash('walkForward'));
const look = stickInput(hash('lookLeft'),hash('lookRight'),hash('lookDown'),hash('lookUp'));
let motion: InputAction | undefined;
let moveId: number | undefined, aimId: number | undefined;
let originX=0, originY=0, lastX=0, lastY=0, dragging=false, tip=0;

function visible(id:string, on:boolean) {
  const node=object(id)!;
  if (!!node.disabled === on) setEnabled(node,on);
}

function clear(self:Agent) {
  moveId=aimId=motion=undefined;
  self.state.steering=false;
  pointer.clear();
  walk.clear();
  look.clear();
  go.set_position(vmath.vector3(),object('walkThumb')!.go);
}

function overlay(self:Agent) {
  const owner=inputFocus();
  const next=method.read();
  const changed=next!==self.state.method;
  self.state.method=next;
  self.state.touch=next==='touch';
  const walking=self.state.touch && !owner;
  visible('walkPad',walking);
  visible('walkThumb',walking);
  visible('chestButton',walking);
  visible('dragHint',walking && tip>0);
  const tuning=owner?.id==='radio' && owner.state.powered && !owner.state.linked;
  visible('radioButtons',self.state.touch && !!tuning);
  visible('exitButton',self.state.touch && !!owner && !tuning);
  visible('standbyButton',self.state.touch && owner?.id==='terminal');

  // Use the same occlusion and reach rules as the standard player.
  let hint=-1;
  if (!self.state.touch) {
    const p=player();
    if (owner) hint=owner.id==='terminal' ? 4 : tuning ? 5 : 6;
    else if (p) {
      const hit=pick(p.eye,p.eye.add(p.direction.mul(self.props.reach ?? 2)));
      if (hit) hint=hit.id==='terminal'?0:hit.id==='partsTray'?1:hit.id==='spareFuse'?2:hit.id==='radio'?3:-1;
    }
  }
  if (changed || hint!==self.state.hint) {
    self.state.hint=hint;
    visible('equipmentHint',hint>=0);
    if (hint>=0) setFrame(meshes(object('equipmentHint')!)[0].url,1,14,2*hint+(next==='controller'?1:0),0);
  }
}

function tap(self: Agent, x: number, y: number) {
  const p=player()!;
  const frame=pickingFrame({eye:p.eye, target:p.eye.add(p.direction), fov:math.rad(self.props.fov)},16/9);
  const ray=screenRay(frame,x/1280,y/720).direction;
  const result=use(self,vmath.vector3(ray.x,ray.y,ray.z));
  self.state.lastUse=result.object ?? '';
}

function contact(self:Agent, p:Contact) {
  if (p.pressed) {
    if (p.x>1054 && p.y>595) { setFlashlight(!flashlight()); return; }
    if (p.x<296 && p.y<292 && moveId===undefined) moveId=p.id;
    else if (aimId===undefined) {
      aimId=p.id;
      originX=lastX=p.x;
      originY=lastY=p.y;
      dragging=false;
    }
  }
  if (p.id===moveId) {
    const x=(p.x-144)/90,y=(p.y-144)/90;
    const gain=p.released ? 0 : radialGain(x,y,.15);
    moveLocal(x*gain,y*gain);
    self.state.steering=gain>0;
    const offset=2*.98*math.tan(math.pi/6)/720*79*gain;
    go.set_position(vmath.vector3(x*offset,y*offset,0),object('walkThumb')!.go);
    if (p.released) moveId=undefined;
  } else if (p.id===aimId) {
    if (math.abs(p.x-originX)+math.abs(p.y-originY)>16) dragging=true;
    if (dragging) {
      turn((lastX-p.x)*.004,(p.y-lastY)*.004);
      lastX=p.x;
      lastY=p.y;
    }
    if (p.released) {
      aimId=undefined;
      if (!dragging) tap(self,p.x,p.y);
    }
  }
}

export default defineScript<Props,State>({
  ...controller,
  init(self) {
    controller.init!(self);
    method.reset();
    self.state.hint=-1;
    self.state.touch=false;
    self.state.lastUse='';
    tip=0;
    clear(self);
    overlay(self);
  },
  onInputFocus(self,active) {
    clear(self);
    controller.onInputFocus!(self,active);
  },
  onWindow(self,event) {
    if (event===window.WINDOW_EVENT_FOCUS_LOST || event===window.WINDOW_EVENT_ICONIFIED) {
      clear(self);
      controller.onInputFocus!(self,false);
    }
  },
  onInput(self,key,action) {
    if (key===hash('unplug')) {
      method.reset();
      clear(self);
      controller.onInputFocus!(self,false);
      return;
    }
    method.push(action);
    if (walk.push(key,action.value) || look.push(key,action.value)) return;
    if (key===hash('fingers') || key===hash('click')) pointer.push(action);
    // A touch can deliver a mouse delta before its own action. Resolve
    // them in update, once both events for this tick have arrived.
    else if (key===undefined) motion=action;
    else controller.onInput!(self,key,action);
  },
  update(self,dt) {
    const input=pointer.read();
    if (input?.touch) {
      if (!self.state.touch) tip=6;
      for (const p of input.contacts) {
        contact(self,p);
        if (inputFocus()) break;
      }
    } else {
      if (motion) controller.onInput!(self,undefined,motion);
      if (input?.contacts[0].pressed) controller.onInput!(self,hash('use'),input.contacts[0]);
    }
    motion=undefined;
    const move=walk.read(), aim=look.read(.09,1.45);
    if (!inputFocus()) {
      if (move.x !== 0 || move.y !== 0) moveLocal(move.x,move.y);
      const rate=math.min(dt,.05);
      turn(-aim.x*2.55*rate,aim.y*1.85*rate);
      tip=math.max(0,tip-dt);
    }
    controller.update!(self,dt);
    overlay(self);
  },
});
