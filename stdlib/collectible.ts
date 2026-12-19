// threefold:collectible — picked up into the inventory (props.item,
// props.count); the object disappears. Reachable inside an open container.
// Event "collected" { item }. Persists `collected`.
import { defineScript, emit, save, setEnabled } from 'threefold/runtime';
import { inventory } from './inventory';
import { Lock, unlocked } from './lock';

export default defineScript<{ item: string; count?: number; lock?: Lock }, { collected: boolean; unlocked?: boolean }>({
  persist: ['collected'],
  reachInside: true,
  init(self) { self.state.collected = false; },
  onLoad(self) { if (self.state.collected) setEnabled(self, false); },
  onUse(self) {
    if (!unlocked(self)) return 'locked';
    self.state.collected = true;
    inventory.add(self.props.item, self.props.count ?? 1);
    setEnabled(self, false);
    emit(self, 'collected', { item: self.props.item });
    save();
    return { result: 'collected', item: self.props.item };
  },
});
