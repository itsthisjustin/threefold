// Advances the figure shader's `time` uniform (its wind, hair flutter and
// expression), the way Swingverse's own loop sets uniforms.time.value each
// frame. With `live: false` the authored time stays, for comparisons.
import { defineScript, setUniform } from 'threefold/runtime';

export default defineScript<{ live: boolean; start: number }, { time: number }>({
  init(self) {
    self.state.time = self.props.start;
    setUniform(self, 'time', self.state.time);
  },
  update(self, dt) {
    if (!self.props.live) return;
    self.state.time += dt;
    setUniform(self, 'time', self.state.time);
  },
});
