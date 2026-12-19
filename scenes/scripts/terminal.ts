import { defineScript, emit, meshes, object, playSound, setEnabled, setLight } from 'threefold/runtime';
import { inventory } from 'threefold/stdlib/inventory';
import { setFrame } from 'threefold/stdlib/atlas';
import * as view from './inspection';

type State = view.Focus & { on:boolean; accepted:boolean; complete:boolean; page:number };
function standby(s:State) {
  s.on=false;
  show(s,0);
  playSound('relay',{speed:.82});
}
function show(s:State, page:number) {
  const screen = object('display')!;
  s.page = page;
  setEnabled(screen,s.on);
  setLight('phosphor',s.on ? .009 : 0);
  setFrame(meshes(screen)[0].url,2,2,page,0);
}
export default defineScript<{ view:view.Inspection; ticket:string },State>({
  init(self) {
    view.reset(self);
    const s = self.state;
    s.on = true;
    s.accepted = s.complete = false;
    show(s,0);
  },
  onUse(self) {
    const s = self.state;
    const radio = object('radio')!;
    view.inspect(self);
    s.on = true;
    playSound('relay');
    if (!s.accepted) {
      s.accepted = true;
      emit(self,'dispatch_read',{ticket:self.props.ticket});
    }
    if (radio.state.linked && !s.complete) {
      s.complete = true;
      emit(self,'report_filed',{ticket:self.props.ticket});
      playSound('signal',{speed:1.2});
    }
    show(s,s.complete ? 3 : radio.state.powered || inventory.count('fuse')>0 ? 2 : 1);
    return s.complete ? 'filed' : 'dispatch';
  },
  onInput(self,key,action) {
    const s = self.state;
    if (!s.focused || s.leaving) return;
    key=view.input(key,action);
    if (key===hash('flashlight')) {
      standby(s);
    } else if (key!==hash('use')) return;
    view.leave(self);
  },
  update(self,dt) {
    const p=view.press(self);
    if (p) {
      if (p.x>=752 && p.x<=960 && p.y>=21 && p.y<=93) {
        standby(self.state);
      }
      view.leave(self);
    }
    view.update(self,dt);
  },
});
