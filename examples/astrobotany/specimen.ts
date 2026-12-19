import { defineScript, meshes, object, playAnimation, stopAnimation } from 'threefold/runtime';
import { setFrame } from 'threefold/stdlib/atlas';
import { inputMethod, InputMethod } from 'threefold/stdlib/input';

const controls = inputMethod();
type State = {
  method: InputMethod; growing: boolean; blooming: boolean;
  cycles: number; blooms: number; row: number;
};

export default defineScript<{}, State>({
  init(self) {
    controls.reset();
    self.state.growing = self.state.blooming = false;
    self.state.cycles = self.state.blooms = 0;
    self.state.row = -1;
  },
  onInput(self, key, action) {
    if (key === hash('unplug')) return controls.reset();
    controls.push(action);
    if (self.state.growing) return;
    const tap = key === hash('fingers') && action.touch?.[0]?.pressed;
    if (!tap && !(key === hash('germinate') && action.pressed)) return;
    self.state.growing = true;
    stopAnimation('specimen_sway');
    playAnimation('specimen_grow');
  },
  onAnimation(self, event) {
    if (event.clip !== 'specimen_grow' || !self.state.growing) return;
    if (event.type === 'animation_finished') {
      self.state.growing = self.state.blooming = false;
      self.state.cycles++;
      playAnimation('specimen_sway', { loop:true });
    } else if (event.event === 'bloom') {
      self.state.blooming = true;
      self.state.blooms++;
    }
  },
  update(self) {
    const s = self.state;
    s.method = controls.read();
    const row = s.blooming ? 4 : s.growing ? 3 : s.method === 'keys' ? 0 : s.method === 'touch' ? 1 : 2;
    if (row === s.row) return;
    s.row = row;
    setFrame(meshes(object('plaque')!)[0].url, 1, 5, row, 0);
  },
});
