// A fuse box. Use it to take the fuse out (into the inventory) or, carrying
// one, to put it back. Publishes { fuse }; events "fuse_removed",
// "fuse_inserted", "needs_fuse". The fuse itself is a separate object
// (props.fuse) shown or hidden to match. Persists { fuse }.
import { defineScript, emit, object, save, setEnabled } from 'threefold/runtime';
import { inventory } from 'threefold/stdlib/inventory';

interface Props { fuse: string; item: string }
interface State { fuse: boolean }

function showFuse(fuseId: string, visible: boolean) {
  const f = object(fuseId);
  if (f) setEnabled(f, visible);
}

export default defineScript<Props, State>({
  persist: ['fuse'],
  init(self) {
    self.state.fuse = true;
    showFuse(self.props.fuse, true);
  },
  onLoad(self) { showFuse(self.props.fuse, self.state.fuse); },
  onUse(self) {
    if (self.state.fuse) {
      self.state.fuse = false;
      showFuse(self.props.fuse, false);
      inventory.add(self.props.item);
      emit(self, 'fuse_removed', { item: self.props.item });
      save();
      return { result: 'fuse_removed', item: self.props.item };
    }
    if (inventory.remove(self.props.item)) {
      self.state.fuse = true;
      showFuse(self.props.fuse, true);
      emit(self, 'fuse_inserted');
      save();
      return 'fuse_inserted';
    }
    emit(self, 'needs_fuse');
    return 'needs_fuse';
  },
});
