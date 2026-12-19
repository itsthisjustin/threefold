import { defineScript, playSound } from 'threefold/runtime';
import * as moving from 'threefold/stdlib/moving';

export default defineScript<moving.MoveProps,moving.MoveState>({
  init(self) { moving.init(self,'slider'); },
  onUse(self) {
    const result = moving.use(self);
    playSound('drawer',{speed:self.state.open ? 1 : 1.17});
    return result;
  },
  update(self,dt) { moving.update(self,'slider',dt); },
});
