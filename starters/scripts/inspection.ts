import { pointerInput, Contact } from 'threefold/stdlib/pointer';
import { inputMethod } from 'threefold/stdlib/input';
import { InputAction, Obj, captureInput, inputFocus, player, setCamera } from 'threefold/runtime';

export interface Inspection {
  eye:[number,number,number]; target:[number,number,number]; fov:number; walkingFov:number;
}
export interface Focus { focused:boolean; leaving:boolean; blend:number }
type Station = Obj<{view:Inspection},Focus>;
const vec = (v:[number,number,number]) => vmath.vector3(v[0],v[1],v[2]);

export function reset(self: Station) {
  self.state.focused = self.state.leaving = false;
  self.state.blend = 0;
  setCamera();
}
export function inspect(self: Station) {
  pointer.clear();
  captureInput(self);
  self.state.focused = true;
  self.state.leaving = false;
}
export function leave(self: Station) { self.state.leaving = true; }

// Keep the player in place. Blend back to the actual pose, even if the
// operator approached from an angle or an unusual eye height.
export function update(self: Station, dt:number) {
  const s = self.state;
  if (!s.focused || inputFocus() !== self) return;
  s.blend = math.min(1,math.max(0,s.blend + (s.leaving ? -1 : 1)*dt/.32));
  if (s.blend===0 && s.leaving) {
    reset(self);
    captureInput();
    return;
  }
  const a = s.blend*s.blend*(3 - 2*s.blend);
  const p = player()!, view = self.props.view;
  const eye = p.eye.add(vec(view.eye).sub(p.eye).mul(a));
  const aim = p.eye.add(p.direction);
  const target = aim.add(vec(view.target).sub(aim).mul(a));
  setCamera({eye,target,viewmodel:true,fov:math.rad(view.walkingFov + a*(view.fov-view.walkingFov))});
}

// Only a new contact can activate a control. A finger held during
// the approach cannot. Defer mouse and touch to the same update.
export const method = inputMethod();
const pointer = pointerInput();
export function input(key:hash | undefined, action:InputAction) {
  if (key===hash('unplug')) { method.reset(); return; }
  method.push(action);
  if (key===hash('fingers') || key===hash('click')) {
    pointer.push(action);
    return;
  }
  return action.pressed ? key : undefined;
}

export function press(self:Station):Contact | undefined {
  if (!self.state.focused || self.state.leaving || inputFocus()!==self) return;
  const frame=pointer.read();
  if (!frame) return;
  for (const p of frame.contacts) if (p.pressed) return p;
}
