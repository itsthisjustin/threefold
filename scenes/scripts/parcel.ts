import { defineScript, meshes } from 'threefold/runtime';

export default defineScript<{ label: string }, { label: string; uses: number; meshes: number }>({
  init(self) {
    self.state.label = self.props.label;
    self.state.uses = 0;
    self.state.meshes = meshes(self).length;
  },
  onUse(self) {
    self.state.uses++;
    return 'inspected';
  },
});
