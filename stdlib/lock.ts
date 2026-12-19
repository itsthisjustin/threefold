// Locks, shared by the standard scripts: props.lock = { key?: item id, locked?: boolean }.
// A locked object refuses use (event "locked", result "locked") until the
// player carries the key; then it unlocks for good (until reset).
import { Obj, emit } from 'threefold/runtime';
import { inventory } from './inventory';

export interface Lock { key?: string; locked?: boolean }

/** true when the object may be used now; otherwise emits "locked". */
export function unlocked(self: Obj<{ lock?: Lock }, { unlocked?: boolean }>): boolean {
  const lock = self.props.lock;
  if (!lock || lock.locked === false || self.state.unlocked) return true;
  if (lock.key !== undefined && inventory.count(lock.key) > 0) { self.state.unlocked = true; return true; }
  emit(self, 'locked');
  return false;
}
