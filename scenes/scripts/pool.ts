import { defineScript, type InstanceHandle, getInstanceCount, acquireInstance,
  updateInstance, releaseInstance, useObject } from 'threefold/runtime';

export default defineScript<{}, { capacity: number; phase: number; bars: InstanceHandle[] }>({
  init(self) {
    self.state.capacity = getInstanceCount(self.id);
    self.state.phase = 0;
    self.state.bars = [];
  },
  onInput(self, id, action) {
    if (id === hash('use') && action.pressed) useObject(self.id);
  },
  onUse(self) {
    const s = self.state;
    switch (s.phase++) {
      case 0: {
        for (let i = 0; i < s.capacity; i++) s.bars.push(acquireInstance(self.id)!);
        updateInstance(s.bars[2], {
          position: vmath.vector3(0, 1, 0), scale: vmath.vector3(1, 2, 1), color: [1, .25, .65],
        });
        return acquireInstance(self.id) ? 'overflow' : 'full';
      }
      case 1:
        releaseInstance(s.bars[2]);
        return 'released';
      case 2:
        s.bars[2] = acquireInstance(self.id)!;
        return 'reused';
      default:
        for (const bar of s.bars) releaseInstance(bar);
        s.bars = [];
        s.phase = 0;
        return 'empty';
    }
  },
});
