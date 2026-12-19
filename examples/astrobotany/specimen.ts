import { defineScript, playAnimation, stopAnimation } from 'threefold/runtime';

export default defineScript<{}, { growing: boolean; elapsed: number }>({
  init(self) {
    self.state.growing = false;
    self.state.elapsed = 0;
  },
  onInput(self, key, action) {
    if (key !== hash('germinate') || !action.pressed || self.state.growing) return;
    self.state.growing = true;
    self.state.elapsed = 0;
    stopAnimation('specimen_sway');
    playAnimation('specimen_grow');
  },
  update(self, dt) {
    if (!self.state.growing) return;
    self.state.elapsed += dt;
    if (self.state.elapsed < 2) return;
    self.state.growing = false;
    playAnimation('specimen_sway', { loop: true });
  },
});
