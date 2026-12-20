// A single interaction edits two of the Model copies. Reset restores the
// authored state before init() is called again.
import { defineScript, getInstanceCount, getInstance, setEnabled,
  setInstanceTransform, setInstanceColor, setInstanceVisible } from 'threefold/runtime';

export default defineScript<{}, { count: number; changed: boolean }>({
  init(self) {
    self.state.count = getInstanceCount(self.id);
    self.state.changed = false;
  },
  onUse(self) {
    if (self.state.changed) {
      setEnabled(self, false);
      return 'hidden';
    }
    const middle = getInstance(self.id, 2);
    setInstanceTransform(self.id, 2, {
      position: vmath.vector3(middle.position.x, 1, 0),
      rotation: vmath.quat_rotation_y(math.pi / 4),
      scale: vmath.vector3(1, 2, 1),
    });
    setInstanceColor(self.id, 2, [1, 0.25, 0.65]);
    setInstanceVisible(self.id, 3, false);
    self.state.changed = true;
    return 'changed';
  },
});
