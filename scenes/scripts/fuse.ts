import { defineScript, emit, object, playSound, setEnabled } from 'threefold/runtime';
import { inventory } from 'threefold/stdlib/inventory';

export default defineScript<{}, { collected:boolean }>({
  reachInside:true,
  init(self) { self.state.collected = false; },
  onUse(self) {
    if (!object('partsTray')!.state.open || object('partsTray')!.moving) return 'closed';
    inventory.add('fuse');
    self.state.collected = true;
    setEnabled(self,false);
    playSound('relay',{speed:1.32});
    emit(self,'collected',{item:'fuse'});
    return 'collected';
  },
});
