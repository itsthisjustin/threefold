import { defineScript, spawnObject, cloneObject, reparentObject, destroyObject, object, pick, useObject } from 'threefold/runtime';

export default defineScript<{}, { phase: number; copies: number; picked: string; solid: boolean }>({
  init(self) {
    self.state.phase = 0;
    self.state.copies = 0;
  },
  onInput(self, id, action) {
    if (id === hash('use') && action.pressed) useObject(self.id);
  },
  update(self) {
    // Check both the interaction target and the solid in the old loading bay.
    const a = vmath.vector3(-.55, 1.5, 0), b = vmath.vector3(-.55, .3, 0);
    const hit = pick(a, b);
    self.state.picked = hit ? hit.id : 'none';
    self.state.solid = !!physics.raycast(a, b, [hash('world')]);
    self.state.copies = (object('front') ? 1 : 0) + (object('rear') ? 1 : 0);
  },
  onUse(self) {
    switch (self.state.phase++) {
      case 0: {
        const first = spawnObject('parcel', 'front', {
          parent: self.id, position: vmath.vector3(-.35, .42, 0), props: { label: 'red' },
        });
        cloneObject(first, 'rear', { position: vmath.vector3(.35, .42, 0), props: { label: 'blue' } });
        return 'loaded';
      }
      case 1:
        go.set_position(vmath.vector3(.9, 0, 0), self.go);
        return 'arrived';
      case 2:
        reparentObject('rear');
        return 'unloaded';
      case 3:
        go.set_position(self.base_pos, self.go);
        return 'returned';
      case 4:
        reparentObject('rear', 'front', false);
        go.set_position(vmath.vector3(0, .6, 0), object('rear')!.go);
        return 'stacked';
      default:
        destroyObject('front');
        self.state.phase = 0;
        return 'cleared';
    }
  },
});
